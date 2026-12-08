import { Component } from '@theme/component';
import { DialogComponent, DialogCloseEvent, DialogOpenEvent } from '@theme/dialog';
import { ThemeEvents, VariantUpdateEvent } from '@theme/events';

/**
 * The ids Attentive's tag looks up with document.getElementById. Attentive fills the trigger with the button.
 */
const ATTENTIVE_IDS = ['attn-waitlist-trigger', 'attn-waitlist-eligibility', 'attn-waitlist-trigger-btn'];
const PARKED_ID_ATTRIBUTE = 'data-attn-parked-id';

/**
 * Wraps Attentive's Back in Stock Waitlist trigger.
 *
 * Attentive checks the selected variant as soon as the URL changes, which can be before the variant picker has
 * updated the page. It also reads the product from ShopifyAnalytics.meta, which still describes the product the
 * page loaded with after the picker swaps in another one. This reports the selected variant once the page is up
 * to date, so the Notify me button always matches it.
 *
 * The buy buttons block also renders inside the quick add dialog, so a product page can hold two triggers.
 * Attentive only ever uses the first element with each id, so only one trigger keeps the ids at a time: the one
 * in the open dialog while it is open, and the one on the page otherwise.
 */
class BackInStockAttentive extends Component {
  /** @type {Element | null} */
  #section = null;

  /** @type {DialogComponent | null} */
  #dialogComponent = null;

  /** @type {string | null} */
  #variantId = null;

  /** @type {string | null} */
  #productId = null;

  /**
   * Quick add can swap in another product without a variant update event, for example when a color swatch loads a
   * different product into the dialog. Watching the product data catches that.
   */
  #dataObserver = new MutationObserver(() => this.#handleDataChange());

  connectedCallback() {
    super.connectedCallback();

    this.#section = this.closest('.shopify-section, dialog');
    this.#section?.addEventListener(ThemeEvents.variantUpdate, this.#handleVariantUpdate);

    this.#productId = this.#data ? String(this.#data.product.id) : null;
    this.#dataObserver.observe(this, { childList: true, subtree: true, characterData: true });

    this.#dialogComponent = this.#findDialogComponent();
    if (this.#dialogComponent) {
      this.#dialogComponent.addEventListener(DialogOpenEvent.eventName, this.#handleDialogOpen);
      this.#dialogComponent.addEventListener(DialogCloseEvent.eventName, this.#handleDialogClose);

      if (this.#dialogComponent.refs.dialog?.open) {
        this.#handleDialogOpen();
      } else {
        this.#parkIds();
      }
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    this.#section?.removeEventListener(ThemeEvents.variantUpdate, this.#handleVariantUpdate);
    this.#dataObserver.disconnect();
    this.#dialogComponent?.removeEventListener(DialogOpenEvent.eventName, this.#handleDialogOpen);
    this.#dialogComponent?.removeEventListener(DialogCloseEvent.eventName, this.#handleDialogClose);
  }

  /**
   * Reads the product data rendered with the trigger.
   * @returns {{ selectedVariantId: string, name: string, currency: string, product: { id: number, variants: { id: number, price: number }[] } } | null}
   */
  get #data() {
    try {
      return JSON.parse(this.querySelector('script[data-product]')?.textContent ?? '');
    } catch (error) {
      return null;
    }
  }

  /**
   * @returns {DialogComponent | null} The dialog component this trigger renders in, if any.
   */
  #findDialogComponent() {
    for (let element = this.parentElement; element; element = element.parentElement) {
      if (element instanceof DialogComponent) return element;
    }

    return null;
  }

  /**
   * Moves Attentive's ids off this trigger, so Attentive cannot find it.
   */
  #parkIds() {
    for (const id of ATTENTIVE_IDS) {
      const element = this.querySelector(`[id="${id}"]`);
      if (!element) continue;

      element.setAttribute(PARKED_ID_ATTRIBUTE, id);
      element.removeAttribute('id');
    }
  }

  /**
   * Gives Attentive's ids to this trigger.
   */
  #restoreIds() {
    for (const id of ATTENTIVE_IDS) {
      const element = this.querySelector(`[id="${id}"], [${PARKED_ID_ATTRIBUTE}="${id}"]`);
      if (!element) continue;

      element.id = id;
      element.removeAttribute(PARKED_ID_ATTRIBUTE);
    }
  }

  /**
   * Takes the ids from every other trigger while the dialog is open, then reports the dialog's product.
   */
  #handleDialogOpen = () => {
    for (const trigger of document.querySelectorAll('back-in-stock-attentive')) {
      if (trigger !== this && trigger instanceof BackInStockAttentive) trigger.#parkIds();
    }

    this.#restoreIds();
    this.#reportProductView();
  };

  /**
   * Hands the ids back to the trigger on the page and reports its product again.
   */
  #handleDialogClose = () => {
    this.#parkIds();

    const pageTrigger = [...document.querySelectorAll('back-in-stock-attentive')].find(
      (trigger) => trigger instanceof BackInStockAttentive && !trigger.#dialogComponent
    );
    if (!(pageTrigger instanceof BackInStockAttentive)) return;

    pageTrigger.#restoreIds();
    pageTrigger.#reportProductView();
  };

  /**
   * Reports the new product when the product data changes to another product while this trigger holds the ids.
   */
  #handleDataChange() {
    const data = this.#data;
    if (!data) return;

    const productId = String(data.product.id);
    if (productId === this.#productId) return;

    this.#productId = productId;
    this.#variantId = null;
    if (this.querySelector('[id="attn-waitlist-trigger"]')) this.#reportProductView();
  }

  /**
   * Passes the selected variant on to Attentive after the variant picker has updated the page.
   * @param {VariantUpdateEvent} event - The variant update event.
   */
  #handleVariantUpdate = (event) => {
    const data = this.#data;
    if (!data || event.detail.data.productId !== String(data.product.id)) return;

    this.#productId = String(data.product.id);
    this.#variantId = String(event.detail.resource?.id ?? data.selectedVariantId);
    this.#reportProductView();
  };

  /**
   * Tells Attentive which product and variant this trigger is for.
   */
  #reportProductView() {
    const data = this.#data;
    const meta = window.ShopifyAnalytics?.meta;
    if (!data || !meta) return;

    const { product, name, currency } = data;
    const variantId = this.#variantId ?? data.selectedVariantId;
    const variant = product.variants.find(({ id }) => String(id) === variantId);
    if (!variant) return;

    if (meta.product?.id !== product.id) meta.product = product;
    meta.selectedVariantId = variantId;

    window.attentive?.analytics?.productView({
      items: [
        {
          productId: String(product.id),
          productVariantId: variantId,
          name,
          price: { value: (variant.price / 100).toFixed(2), currency },
        },
      ],
    });
  }
}

if (!customElements.get('back-in-stock-attentive')) {
  customElements.define('back-in-stock-attentive', BackInStockAttentive);
}
