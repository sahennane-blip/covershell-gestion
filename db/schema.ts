import {
  sqliteTable,
  integer,
  text,
  real,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
export const orders = sqliteTable(
  "orders",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    trackingVersion: integer("tracking_version"),
    phone: text("phone"),
    manualReference: text("manual_reference"),
    financeExcludedAt: text("finance_excluded_at"),
    deletedAt: text("deleted_at"),
    channel: text("channel").notNull().default("Vente directe"),
    shopifyOrderId: text("shopify_order_id"),
    shopifyOrderName: text("shopify_order_name"),
    lineItems: text("line_items"),
    gatewaySeq: integer("gateway_seq"),
    customer: text("customer").notNull(),
    deliveryAddress: text("delivery_address"),
    city: text("city"),
    subtotal: real("subtotal"),
    shippingFee: real("shipping_fee"),
    shippingTitle: text("shipping_title"),
    comment: text("comment"),
    collection: text("collection").notNull(),
    design: text("design").notNull(),
    model: text("model").notNull(),
    type: text("type").notNull(),
    amount: real("amount").notNull(),
    status: text("status").notNull().default("À produire"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("orders_shopify_order_id_unique").on(table.shopifyOrderId),
    uniqueIndex("orders_manual_reference_unique").on(table.manualReference),
  ],
);
export const expenses = sqliteTable("expenses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  deletedAt: text("deleted_at"),
  operationDate: text("operation_date"),
  revision: integer("revision").notNull().default(0),
  label: text("label").notNull(),
  category: text("category").notNull(),
  amount: real("amount").notNull(),
  createdAt: text("created_at").notNull(),
});
/** Money coming in outside of orders (equipment sale, contribution…); future dates = planned. */
export const incomes = sqliteTable("incomes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  operationDate: text("operation_date").notNull(),
  label: text("label").notNull(),
  category: text("category").notNull(),
  amount: real("amount").notNull(),
  createdAt: text("created_at").notNull(),
  createdBy: text("created_by"),
  revision: integer("revision").notNull().default(0),
  deletedAt: text("deleted_at"),
});
export const inventory = sqliteTable("inventory", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  item: text("item").notNull(),
  blankType: text("blank_type"),
  category: text("category").notNull(),
  quantity: integer("quantity").notNull().default(0),
  minimum: integer("minimum").notNull().default(0),
});
export const workflowOrders = sqliteTable("workflow_orders", {
  orderId: integer("order_id").primaryKey(),
  revision: integer("revision").notNull().default(0),
  payload: text("payload").notNull(),
});
export const artworks = sqliteTable("artworks", {
  ref: text("ref").primaryKey(),
  name: text("name").notNull(),
  collection: text("collection").notNull(),
  types: text("types").notNull(),
  file: text("file").notNull(),
  template: text("template").notNull(),
});
export const finishedUnits = sqliteTable("finished_units", {
  id: text("id").primaryKey(),
  productId: text("product_id"),
  productName: text("product_name"),
  collectionId: text("collection_id"),
  collectionName: text("collection_name"),
  artworkRef: text("artwork_ref").notNull(),
  model: text("model").notNull(),
  type: text("type").notNull(),
  location: text("location").notNull(),
  state: text("state").notNull(),
  orderId: integer("order_id"),
  originOrderId: integer("origin_order_id"),
  createdAt: text("created_at").notNull(),
});
export const workflowEvents = sqliteTable("workflow_events", {
  id: text("id").primaryKey(),
  orderId: integer("order_id"),
  action: text("action").notNull(),
  actor: text("actor").notNull(),
  account: text("account").notNull(),
  detail: text("detail").notNull(),
  createdAt: text("created_at").notNull(),
});
export const workflowSettings = sqliteTable("workflow_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
export const workflowGuard = sqliteTable("workflow_guard", {
  id: text("id").primaryKey(),
  value: integer("value").notNull(),
});

export const associateContributions = sqliteTable("associate_contributions", {
  id: text("id").primaryKey(),
  direction: text("direction"),
  label: text("label").notNull(),
  operationDate: text("operation_date").notNull(),
  category: text("category").notNull(),
  amount: real("amount").notNull(),
  revision: integer("revision").notNull().default(0),
  createdAt: text("created_at").notNull(),
  deletedAt: text("deleted_at"),
});
export const associateContributionEvents = sqliteTable(
  "associate_contribution_events",
  {
    id: text("id").primaryKey(),
    contributionId: text("contribution_id").notNull(),
    action: text("action").notNull(),
    account: text("account").notNull(),
    detail: text("detail").notNull(),
    createdAt: text("created_at").notNull(),
  },
);

export const couriers = sqliteTable("couriers", {
  name: text("name").primaryKey(),
  // internal = own driver paying cash; company = delivery company (bank transfer)
  kind: text("kind").notNull().default("internal"),
  feePerDelivered: real("fee_per_delivered").notNull().default(0),
  feePerReturn: real("fee_per_return").notNull().default(0),
  zone: text("zone").notNull().default("casablanca"),
  active: integer("active").notNull().default(1),
  sort: integer("sort").notNull().default(0),
});
export const settlements = sqliteTable("settlements", {
  id: text("id").primaryKey(),
  courier: text("courier").notNull(),
  amount: real("amount").notNull(),
  expected: real("expected").notNull(),
  fees: real("fees").notNull().default(0),
  orderCount: integer("order_count").notNull(),
  reference: text("reference"),
  note: text("note"),
  account: text("account").notNull(),
  actor: text("actor").notNull(),
  createdAt: text("created_at").notNull(),
});
