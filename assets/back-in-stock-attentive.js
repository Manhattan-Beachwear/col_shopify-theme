import { Component } from '@theme/component';
import { ThemeEvents, VariantUpdateEvent } from '@theme/events';

/**
 * Wraps Attentive's Back in Stock Waitlist trigger.
 *
 * Attentive checks the selected variant as soon as the URL changes, which can be before the variant picker has
 * updated the page. It also reads the product from ShopifyAnalytics.meta, which still describes the product the
 * page loaded with after the picker swaps in another one. This reports the selected variant once the page is up
 * to date, so the Notify me button always matches it.
 */
class BackInStockAttentive extends Component {
  /** @type {Element | null} */
  #section = null;

  connectedCallback() {
    super.connectedCallback();

    this.#section = this.closest('.shopify-section, dialog');
    this.#section?.addEventListener(ThemeEvents.variantUpdate, this.#handleVariantUpdate);
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    this.#section?.removeEventListener(ThemeEvents.variantUpdate, this.#handleVariantUpdate);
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
   * Passes the selected variant on to Attentive after the variant picker has updated the page.
   * @param {VariantUpdateEvent} event - The variant update event.
   */
  #handleVariantUpdate = (event) => {
    const data = this.#data;
    const meta = window.ShopifyAnalytics?.meta;
    if (!data || !meta || event.detail.data.productId !== String(data.product.id)) return;

    const { product, name, currency } = data;
    const isNewProduct = meta.product?.id !== product.id;
    const variantId = String(event.detail.resource?.id ?? data.selectedVariantId);
    const variant = product.variants.find(({ id }) => String(id) === variantId);
    if (!variant) return;

    if (isNewProduct) meta.product = product;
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
  };
}

if (!customElements.get('back-in-stock-attentive')) {
  customElements.define('back-in-stock-attentive', BackInStockAttentive);
}
