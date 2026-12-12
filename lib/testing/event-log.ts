import type {
  ProductEvent,
  ProductEventType,
} from "@handijitcom/domain-product";

/** A refusal a test hook gives: the event type, which of them, the sentence and its field. */
type TestRefusal = {
  type: ProductEventType;
  when?: (event: ProductEvent) => boolean;
  message: string;
  field?: string;
};

/** The event log of a test (`createEventLog`). */
type EventLog = {
  /** The service's `onEvent`. */
  readonly onEvent: (event: ProductEvent) => void;
  /** Every event so far, in order. */
  readonly events: ProductEvent[];
  /** The recorded events of one type. */
  readonly of: <T extends ProductEventType>(
    type: T
  ) => Extract<ProductEvent, { type: T }>[];
  /** Refuses every later event of `type` that `when` accepts. */
  readonly refuse: (refusal: TestRefusal) => void;
  /** Forgets the events and the refusals. */
  readonly clear: () => void;
};

/**
 * Records every event of a service (`onEvent`) and refuses the ones a test names, as the stock
 * ledger's hooks would (a product with movements, a variant on a document).
 */
const createEventLog = (): EventLog => {
  const events: ProductEvent[] = [];
  const refusals: TestRefusal[] = [];
  const onEvent = (event: ProductEvent): void => {
    events.push(event);
    if (!("refuse" in event)) return;
    for (const refusal of refusals)
      if (refusal.type === event.type && (refusal.when?.(event) ?? true))
        event.refuse(refusal.message, refusal.field);
  };
  return {
    onEvent,
    events,
    of: <T extends ProductEventType>(type: T) =>
      events.filter(
        (event): event is Extract<ProductEvent, { type: T }> =>
          event.type === type
      ),
    refuse: (refusal: TestRefusal): void => {
      refusals.push(refusal);
    },
    clear: (): void => {
      events.length = 0;
      refusals.length = 0;
    },
  };
};

export type { EventLog, TestRefusal };
export default createEventLog;
