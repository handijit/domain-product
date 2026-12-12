// Test helpers for programs and packages that build on the product card. The list below IS the
// entry's public contract; this file holds no logic.
import createEventLog from "./testing/event-log";
import type { EventLog, TestRefusal } from "./testing/event-log";
import productInput from "./testing/product-input";
import type { ProductInputOptions } from "./testing/product-input";

export { createEventLog, productInput };
export type { EventLog, ProductInputOptions, TestRefusal };
