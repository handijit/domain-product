import type { Price4 } from "@handijitcom/decimal";

import type {
  AxisId,
  GroupId,
  ProductId,
  ProductUnitId,
  UnitId,
  VariantId,
} from "./ids";
import type { ProductInput } from "./inputs";
import type { ProductDetail, Status } from "./model";

/**
 * Says no to the write an event announces: the sentence the user reads, and the form field it
 * belongs to. Every refusal of one save is collected and answered together (`INVALID`).
 */
type Refuse = (message: string, field?: string) => void;
/**
 * What the module tells the program inside each write's transaction (data contract §3.2: the
 * stock ledger and the engine follow the card through `@handijitcom/engine-kit`'s event hooks). The
 * `…ing` events come before the write and carry `refuse`; a hook that throws undoes the whole
 * write. The others come after it.
 */
type ProductEvent =
  /**
   * A card is about to be saved: `before` is the stored card (null for a new one), `input` what
   * will be written. The stock ledger refuses a base unit or tracking change of a product that
   * moved, an IMEI format while a serial in stock is no IMEI.
   */
  | {
      readonly type: "product.product.saving";
      readonly before: ProductDetail | null;
      readonly input: ProductInput;
      readonly refuse: Refuse;
    }
  | {
      readonly type: "product.product.saved";
      readonly productId: ProductId;
      readonly isNew: boolean;
      readonly variantIds: readonly VariantId[];
    }
  /** A card is about to be removed: the ledger refuses one with movements, counts or scans. */
  | {
      readonly type: "product.product.removing";
      readonly productId: ProductId;
      readonly code: string;
      readonly variantIds: readonly VariantId[];
      readonly refuse: Refuse;
    }
  | {
      readonly type: "product.product.removed";
      readonly productId: ProductId;
      readonly variantIds: readonly VariantId[];
    }
  | {
      readonly type: "product.product.status_changed";
      readonly productIds: readonly ProductId[];
      readonly status: Status;
    }
  /**
   * A variant was added or changed (its stock code, label, values, prices, status or order),
   * by a card save or by an axis value's new name: the engine marks its marketplace listings
   * dirty. Told before the card's `product.product.saved`.
   */
  | {
      readonly type: "product.variant.saved";
      readonly productId: ProductId;
      readonly variantId: VariantId;
      readonly isNew: boolean;
    }
  /** `variants.setSalePrice` gave a variant another price; the rest of its card is as it was. */
  | {
      readonly type: "product.variant.priced";
      readonly productId: ProductId;
      readonly variantId: VariantId;
      readonly before: Price4 | null;
      readonly after: Price4;
    }
  /** A variant left out of a saved card is about to go: one with movements stays. */
  | {
      readonly type: "product.variant.removing";
      readonly productId: ProductId;
      readonly variantId: VariantId;
      readonly sku: string;
      readonly refuse: Refuse;
    }
  /** A product unit left out of a saved card is about to go: one on a document stays. */
  | {
      readonly type: "product.product_unit.removing";
      readonly productId: ProductId;
      readonly productUnitId: ProductUnitId;
      readonly unitId: UnitId;
      readonly refuse: Refuse;
    }
  /** A group is about to go (its products and sub-groups move up): an open count may refuse. */
  | {
      readonly type: "product.group.removing";
      readonly groupId: GroupId;
      readonly refuse: Refuse;
    }
  | {
      readonly type: "product.barcode.linked";
      readonly productId: ProductId;
      readonly variantId: VariantId;
      readonly code: string;
    }
  /** An axis was saved; the variants of these products took their labels again. */
  | {
      readonly type: "product.axis.saved";
      readonly axisId: AxisId;
      readonly productIds: readonly ProductId[];
    };

/** The type names of `ProductEvent`. */
type ProductEventType = ProductEvent["type"];

export type { Refuse, ProductEvent, ProductEventType };
