// The product card over a program's node:sqlite file: table declarations, migrations and the
// service face. The list below IS the entry's public contract; this file
// holds no logic.
import type { GroupNode } from "./sqlite/catalog";
import type { ProductServiceOptions } from "./sqlite/context";
import {
  fixedId,
  SEED_IDS,
  seedAxisId,
  seedAxisValueId,
  systemUnitId,
} from "./sqlite/fixed-ids";
import type { VariantInfo } from "./sqlite/lookups";
import type { PriceListsPart } from "./sqlite/price-lists";
import { productRecord } from "./sqlite/product-record";
import type {
  ProductRecord,
  ProductRecordChange,
  ProductRecordExtra,
  ProductRecordOptions,
  ProductRecordQuery,
  ProductRecordRow,
  ProductRecordSave,
} from "./sqlite/product-record";
import {
  PRODUCT_MODULE,
  migrateProductSchema,
  productSearchText,
  SEED_AT,
  PRODUCT_SCHEMA_STEPS,
  PRODUCT_SCHEMA_SQL,
  PRODUCT_SCHEMA_VERSION,
  productSchemaVersion,
} from "./sqlite/schema";
import { createProductService } from "./sqlite/service";
import type { ProductService } from "./sqlite/service";
import { PRODUCT_TABLES } from "./sqlite/tables";
import { dropInheritedVatRates } from "./sqlite/vat";
import type { VatCard, VatResolver, VatSources } from "./sqlite/vat";

export {
  PRODUCT_MODULE,
  createProductService,
  dropInheritedVatRates,
  fixedId,
  migrateProductSchema,
  productRecord,
  productSearchText,
  SEED_AT,
  SEED_IDS,
  seedAxisId,
  seedAxisValueId,
  systemUnitId,
  PRODUCT_SCHEMA_STEPS,
  PRODUCT_SCHEMA_SQL,
  PRODUCT_SCHEMA_VERSION,
  PRODUCT_TABLES,
  productSchemaVersion,
};
export type {
  GroupNode,
  PriceListsPart,
  ProductRecord,
  ProductRecordChange,
  ProductRecordExtra,
  ProductRecordOptions,
  ProductRecordQuery,
  ProductRecordRow,
  ProductRecordSave,
  ProductService,
  ProductServiceOptions,
  VariantInfo,
  VatCard,
  VatResolver,
  VatSources,
};
export type { SubjectMove, SubjectMover } from "./sqlite/subject-move";
