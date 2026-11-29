"use client";
import React, { useEffect, useMemo, useState } from "react";
import WorkflowPanel from "./workflow-panel";
import Board from "./ops/board";
import Dashboard from "./ops/dashboard";
import OrderDrawer from "./ops/order-drawer";
import NewOrder from "./ops/new-order";
import OrdersList from "./ops/orders-list";
import Settlements from "./ops/settlements";
import { useOps } from "./ops/use-ops";
import { buildRows } from "./ops/shared";
import AssociateContributions from "./associate-contributions";
import Incomes from "./incomes";
import ExpenseFields from "./expense-fields";
import { financeSummary, type FinanceSummary } from "@/lib/finance";
import { type Expense } from "@/lib/expense-details";
import { blankStockType } from "@/lib/workflow";
import { orderReference } from "@/lib/order-details";
import {
  LayoutDashboard,
  KanbanSquare,
  HandCoins,
  ShoppingBag,
  Wallet,
  Boxes,
  Plus,
  PackageCheck,
  RefreshCw,
  Truck,
} from "lucide-react";
type Order = {
  trackingVersion: number | null;
  phone: string | null;
  manualReference: string | null;
  channel: string;
  id: number;
  shopifyOrderId: string | null;
  shopifyOrderName: string | null;
  lineItems: string | null;
  deliveryAddress: string | null;
  comment: string | null;
  customer: string;
  collection: string;
  design: string;
  model: string;
  type: string;
  amount: number;
  status: string;
  createdAt: string;
  deliveredAt?: string;
};
type Stock = {
  blankType: string | null;
  id: number;
  item: string;
  category: string;
  quantity: number;
  minimum: number;
};
const statuses = [
  "À produire",
  "En production",
  "À livrer",
  "En livraison",
  "Livrée",
  "En retour",
  "Annulée",
];
const models = Array.from({ length: 8 }, (_, i) => i + 11).flatMap((n) => [
  `${n}`,
  `${n} Pro`,
  `${n} Pro Max`,
  ...(n >= 12 ? [`${n} mini`] : []),
]);
const money = (n: number) =>
  new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 }).format(n) +
  " DH";
const orderNumber = orderReference;
type ProductItem = {
  title: string;
  variant?: string;
  quantity: number;
  model: string;
  type: string;
  collection: string;
};
const itemsFor = (o: Order): ProductItem[] => {
  if (o.lineItems) {
    try {
      return JSON.parse(o.lineItems) as ProductItem[];
    } catch {}
  }
  return [
    {
      title: o.design,
      quantity: 1,
      model: o.model,
      type: o.type,
      collection: o.collection,
    },
  ];
};
const countProducts = (
  orders: Order[],
  key: "collection" | "model" | "type" | "title",
) => {
  const counts: Record<string, number> = {};
  for (const order of orders)
    for (const item of itemsFor(order)) {
      const label = item[key] || "À préciser";
      counts[label] = (counts[label] || 0) + (Number(item.quantity) || 1);
    }
  return Object.entries(counts).sort((a, b) => b[1] - a[1]);
};
const day = (s: string) =>
  new Date(s).toLocaleDateString("fr-MA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
function tally(a: string[]) {
  return Object.entries(
    a.reduce(
      (r, v) => ((r[v] = (r[v] || 0) + 1), r),
      {} as Record<string, number>,
    ),
  ).sort((x, y) => y[1] - x[1]);
}
export default function Workspace() {
  const [stockCategory, setStockCategory] = useState("Pochettes vides"),
    [tab, setTab] = useState("Dashboard"),
    [data, setData] = useState<{
      orders: Order[];
      expenses: Expense[];
      autoExpenses?: {
        id: string;
        auto: true;
        orderId: number;
        label: string;
        category: string;
        amount: number;
        operationDate: string | null;
      }[];
      inventory: Stock[];
      finance: FinanceSummary;
      canEditExpense?: boolean;
      canDeleteExpense?: boolean;
      canDeleteOrder?: boolean;
    }>({
      orders: [],
      expenses: [],
      inventory: [],
      finance: financeSummary([], [], 0),
    }),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [form, setForm] = useState(""),
    [editingOrder, setEditingOrder] = useState<number | null>(null),
    [success, setSuccess] = useState(""),
    [period, setPeriod] = useState("Mois"),
    [shopifyConfig, setShopifyConfig] = useState<{
      ready: boolean;
      configured?: boolean;
      webhookUrl?: string;
    } | null>(null),
    [shopifySecret, setShopifySecret] = useState(""),
    [deletedOrder, setDeletedOrder] = useState<{
      id: number;
      deletedAt: string;
    } | null>(null),
    [removing, setRemoving] = useState<number | null>(null),
    [removingExpense, setRemovingExpense] = useState<number | null>(null),
    [editingExpense, setEditingExpense] = useState<Expense | null>(null),
    [savingExpense, setSavingExpense] = useState(false),
    [openOrder, setOpenOrder] = useState<number | null>(null),
    [newOrder, setNewOrder] = useState(false),
    [boardStage, setBoardStage] = useState<string | undefined>(),
    [settleCourier, setSettleCourier] = useState<string | undefined>();
  const ops = useOps();
  const openRow = useMemo(
    () =>
      openOrder === null
        ? null
        : buildRows(ops.data).find((r) => r.order.id === openOrder) || null,
    [ops.data, openOrder],
  );
  const go = (next: string) => {
    setTab(next);
    setForm("");
    setEditingOrder(null);
    if (["Dashboard", "Stock", "Finances"].includes(next)) void refresh();
  };
  const refresh = async () => {
    try {
      const r = await fetch("/api/data", { cache: "no-store" });
      if (!r.ok) throw Error();
      setData(await r.json());
      setError("");
    } catch {
      setError("Impossible de charger les données. Réessayez.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    refresh();
    fetch("/api/shopify/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((x) =>
        setShopifyConfig(
          x as {
            ready: boolean;
            configured?: boolean;
            webhookUrl?: string;
          } | null,
        ),
      )
      .catch(() => {});
  }, []);
  useEffect(() => {
    const context = (
      document as Document & {
        modelContext?: {
          registerTool: (
            tool: unknown,
            options: { signal: AbortSignal },
          ) => void | Promise<void>;
        };
      }
    ).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    void Promise.resolve(
      context.registerTool(
        {
          name: "create_covershell_order",
          title: "Créer une commande CoverShell",
          description:
            "Enregistre une commande avec téléphone, adresse, commentaire et référence WA ou VD indépendante de Shopify.",
          inputSchema: {
            type: "object",
            properties: {
              phone: { type: "string" },
              channel: { type: "string", enum: ["WhatsApp", "Vente directe"] },
              customer: { type: "string" },
              collection: { type: "string" },
              design: { type: "string" },
              model: { type: "string" },
              type: { type: "string", enum: ["2D", "3D"] },
              amount: { type: "number", exclusiveMinimum: 0 },
              deliveryAddress: { type: "string" },
              comment: { type: "string" },
            },
            required: [
              "phone",
              "customer",
              "collection",
              "design",
              "model",
              "type",
              "amount",
              "deliveryAddress",
            ],
            additionalProperties: false,
          },
          annotations: { readOnlyHint: false },
          execute: async (input: unknown) => {
            const d = input as Record<string, unknown>;
            if (
              !d ||
              [
                "phone",
                "customer",
                "collection",
                "design",
                "model",
                "deliveryAddress",
              ].some((k) => typeof d[k] !== "string" || !String(d[k]).trim()) ||
              !["2D", "3D"].includes(String(d.type)) ||
              typeof d.amount !== "number" ||
              d.amount <= 0
            )
              throw Error("Champs invalides");
            const r = await fetch("/api/data", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ kind: "orders", ...d }),
            });
            if (!r.ok) throw Error("Enregistrement impossible");
            const result = (await r.json()) as {
              orderNumber?: number;
              reference?: string;
              error?: string;
            };
            await refresh();
            return {
              saved: true,
              orderNumber: result.reference || "#" + result.orderNumber,
            };
          },
        },
        { signal: lifecycle.signal },
      ),
    ).catch(() => {});
    return () => lifecycle.abort();
  }, []);
  const mutate = async (method: string, payload: object) => {
    try {
      const r = await fetch("/api/data", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) throw Error();
      const result = (await r.json()) as {
        orderNumber?: number;
        reference?: string;
        error?: string;
      };
      setForm("");
      setEditingOrder(null);
      setSuccess(
        method === "POST" && "orderNumber" in result
          ? "Commande " +
              (result.reference || "#" + result.orderNumber) +
              " créée."
          : "Modifications enregistrées.",
      );
      await refresh();
    } catch {
      setError(
        "Enregistrement impossible. Vérifiez les champs puis réessayez.",
      );
    }
  };
  const removeOrder = async (o: { id: number; createdAt: string; ref?: string }) => {
    if (
      removing !== null ||
      !confirm(
        "Supprimer " +
          (o.ref || "#" + o.id) +
          " du suivi ? Les mouvements de stock et d’espèces restent conservés.",
      )
    )
      return;
    setRemoving(o.id);
    try {
      const r = await fetch("/api/orders/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete",
          id: o.id,
          createdAt: o.createdAt,
        }),
      });
      const body = (await r.json()) as { error?: string; deletedAt: string };
      if (!r.ok) throw Error(body.error);
      await Promise.all([refresh(), ops.reload()]);
      setDeletedOrder({ id: o.id, deletedAt: body.deletedAt });
      setEditingOrder(null);
      setSuccess("Commande " + (o.ref || "#" + o.id) + " supprimée du suivi.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Suppression impossible.");
    } finally {
      setRemoving(null);
    }
  };
  const [feeEdit, setFeeEdit] = useState<{ id: string; value: string } | null>(null);
  const [feeBusy, setFeeBusy] = useState(false);
  const feeAction = async (
    e: { orderId: number; label: string; amount: number },
    values: Record<string, unknown>,
    done: string,
  ) => {
    const flow = ops.data.flows.find((f) => f.orderId === e.orderId);
    if (!flow || feeBusy) return;
    setFeeBusy(true);
    setError("");
    try {
      await ops.act(flow, "feeCharge", values);
      await refresh();
      setFeeEdit(null);
      setSuccess(done);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Modification impossible.");
    } finally {
      setFeeBusy(false);
    }
  };
  const removeExpense = async (e: Expense) => {
    if (
      removingExpense !== null ||
      !confirm(
        "Supprimer la charge « " + e.label + " » de " + money(e.amount) + " ?",
      )
    )
      return;
    setRemovingExpense(e.id);
    setError("");
    try {
      const r = await fetch("/api/expenses/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: e.id,
          createdAt: e.createdAt,
          revision: e.revision,
        }),
      });
      const result = (await r.json()) as { error?: string };
      if (!r.ok) throw Error(result.error);
      await refresh();
      setSuccess("Charge supprimée. Les totaux ont été actualisés.");
      if (editingExpense?.id === e.id) setEditingExpense(null);
      setDeletedOrder(null);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Suppression impossible.",
      );
    } finally {
      setRemovingExpense(null);
    }
  };
  const saveExpense = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingExpense || savingExpense) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setSavingExpense(true);
    setError("");
    try {
      const r = await fetch("/api/expenses/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          id: editingExpense.id,
          createdAt: editingExpense.createdAt,
          revision: editingExpense.revision,
          ...fields,
        }),
      });
      const body = (await r.json()) as { error?: string };
      if (!r.ok) throw Error(body.error);
      setEditingExpense(null);
      setDeletedOrder(null);
      await refresh();
      setSuccess("Charge modifiée. Les totaux ont été actualisés.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Modification impossible.");
    } finally {
      setSavingExpense(false);
    }
  };
  const restoreOrder = async () => {
    if (!deletedOrder || removing !== null) return;
    setRemoving(deletedOrder.id);
    try {
      const r = await fetch("/api/orders/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", ...deletedOrder }),
      });
      const body = (await r.json()) as { error?: string };
      if (!r.ok) throw Error(body.error);
      await Promise.all([refresh(), ops.reload()]);
      setDeletedOrder(null);
      setSuccess("Commande restaurée.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Restauration impossible.");
    } finally {
      setRemoving(null);
    }
  };
  const submit = (e: React.FormEvent<HTMLFormElement>, kind: string) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    mutate("POST", { kind, ...values });
  };
  const current = useMemo(() => {
    const now = new Date();
    return data.orders.filter((o) => {
      const d = new Date(
        o.status === "Livrée" && o.deliveredAt ? o.deliveredAt : o.createdAt,
      );
      return period === "Jour"
        ? d.toDateString() === now.toDateString()
        : period === "Semaine"
          ? now.getTime() - d.getTime() < 7 * 86400000
          : now.getMonth() === d.getMonth() &&
            now.getFullYear() === d.getFullYear();
    });
  }, [data.orders, period]);
  const paid = current.filter((o) => o.status === "Livrée"),
    ca = paid.reduce((a, o) => a + o.amount, 0),
    expenseTotal = data.finance.expenseTotal;
  const shortNav: Record<string, string> = {
    Dashboard: "Accueil",
    Opérations: "Opérations",
    Commandes: "Liste",
    Encaissements: "Caisse",
    Finances: "Finance",
  };
  const pendingCount = ops.data.flows.filter(
    (f) => f.simple && f.stage === "À confirmer",
  ).length;
  const nav = [
    ["Dashboard", LayoutDashboard],
    ["Opérations", KanbanSquare],
    ["Commandes", ShoppingBag],
    ["Encaissements", HandCoins],
    ["Stock", Boxes],
    ["Finances", Wallet],
    ...(shopifyConfig ? [["Shopify", ShoppingBag] as const] : []),
  ] as const;
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img
            className="brand-logo"
            src="/covershell-logo.png"
            alt="CoverShell"
          />
          <small className="brand-label">STUDIO / GESTION</small>
        </div>
        <nav aria-label="Navigation principale">
          {nav.map(([label, Icon]) => (
            <button
              key={label}
              className={tab === label ? "active" : ""}
              onClick={() => go(label)}
            >
              <Icon size={19} />
              <span className="nav-long">{label}</span>
              <span className="nav-short">{shortNav[label] || label}</span>
              {label === "Opérations" && pendingCount > 0 && (
                <em className="nav-count">{pendingCount}</em>
              )}
            </button>
          ))}
        </nav>
        <div className="sidefoot">
          {ops.data.operator ? "Connecté : " + ops.data.operator : "Vue interne · MAD"}
        </div>
      </aside>
      <main className="main">
        <header className="top">
          <div>
            <div className="eyebrow">COVERSHELL / OPÉRATIONS</div>
            <h1>{tab}</h1>
          </div>
          <div className="actions">
            <button
              className="ghost"
              onClick={() => void Promise.all([refresh(), ops.reload()])}
              aria-label="Actualiser"
            >
              <RefreshCw size={17} />
            </button>
            {["Dashboard", "Opérations", "Commandes"].includes(tab) && (
              <button className="primary" onClick={() => setNewOrder(true)}>
                <Plus size={17} /> Commande
              </button>
            )}
            {["Stock", "Finances"].includes(tab) && (
              <button
                className="primary"
                onClick={() => setForm(form ? "" : tab)}
              >
                <Plus size={17} /> Ajouter
              </button>
            )}
          </div>
        </header>
        {error && (
          <div role="alert" className="alert">
            {error}
          </div>
        )}
        {success && (
          <div role="status" className="success">
            {success}
            {deletedOrder && (
              <button
                className="textbutton"
                disabled={removing !== null}
                onClick={restoreOrder}
              >
                Annuler la suppression
              </button>
            )}
          </div>
        )}
        {loading && ["Stock", "Finances"].includes(tab) ? (
          <div className="empty">Chargement des données…</div>
        ) : (
          <>
            {form && (
              <section className="panel formpanel">
                <div className="sectionhead">
                  <h2>
                    {form === "Stock"
                        ? "Nouvel article"
                        : "Nouvelle charge"}
                  </h2>
                  <button className="textbutton" onClick={() => setForm("")}>
                    Fermer
                  </button>
                </div>
                <form
                  onSubmit={(e) =>
                    submit(
                      e,
                      form === "Stock"
                          ? "inventory"
                          : "expenses",
                    )
                  }
                  className="entrygrid"
                >
                  {form === "Stock" ? (
                    <>
                      <label>
                        Article
                        <input
                          name="item"
                          required
                          placeholder="Ex. Pochette vierge iPhone 15 Pro"
                        />
                      </label>
                      <label>
                        Catégorie
                        <select
                          name="category"
                          value={stockCategory}
                          onChange={(e) => setStockCategory(e.target.value)}
                        >
                          <option>Pochettes vides</option>
                          <option>Emballage</option>
                          <option>Impression</option>
                          <option>Autre</option>
                        </select>
                      </label>
                      {stockCategory === "Pochettes vides" && (
                        <label>
                          Type de pochette
                          <select name="blankType" required defaultValue="">
                            <option value="">Choisir</option>
                            <option>2D</option>
                            <option>3D</option>
                          </select>
                        </label>
                      )}
                      <label>
                        Quantité
                        <input name="quantity" type="number" min="0" required />
                      </label>
                      <label>
                        Seuil minimum
                        <input
                          name="minimum"
                          type="number"
                          min="0"
                          defaultValue="5"
                          required
                        />
                      </label>
                    </>
                  ) : (
                    <ExpenseFields />
                  )}
                  <button className="primary submit" type="submit">
                    Enregistrer
                  </button>
                </form>
              </section>
            )}
            {tab === "Dashboard" && (
              <Dashboard
                ops={ops}
                inventory={data.inventory}
                onStage={(stage) => {
                  setBoardStage(stage);
                  go("Opérations");
                }}
                onOpen={setOpenOrder}
                onSettle={(c) => {
                  setSettleCourier(c);
                  go("Encaissements");
                }}
              />
            )}
            {tab === "Opérations" && (
              <Board
                key={boardStage || "board"}
                ops={ops}
                initialStage={boardStage}
                onOpen={setOpenOrder}
                onSettle={(c) => {
                  setSettleCourier(c);
                  go("Encaissements");
                }}
              />
            )}
            {tab === "Commandes" && (
              <OrdersList
                ops={ops}
                onOpen={setOpenOrder}
                canDelete={data.canDeleteOrder}
                onDelete={removeOrder}
              />
            )}
            {tab === "Encaissements" && (
              <Settlements
                key={settleCourier || "settle"}
                ops={ops}
                initialCourier={settleCourier}
                onOpen={setOpenOrder}
              />
            )}
            {tab === "Shopify" && shopifyConfig && (
              <section className="panel shopify-config">
                <h2>Synchronisation Shopify</h2>
                <p>
                  Les commandes sont importées dès leur création sur Shopify.
                  Leur numéro Shopify devient la référence visible dans la
                  plateforme.
                </p>
                <p>
                  <strong>État :</strong>{" "}
                  {shopifyConfig.configured
                    ? "Connexion configurée"
                    : shopifyConfig.ready
                      ? "En attente de la clé de signature"
                      : "Passerelle en préparation"}
                </p>
                {shopifyConfig.ready && (
                  <>
                    <p>
                      Dans Shopify : Paramètres → Notifications → Webhooks.
                      Créez un webhook « Création de commande » au format JSON
                      et utilisez cette URL :
                    </p>
                    <code>{shopifyConfig.webhookUrl}</code>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const r = await fetch("/api/shopify/config", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ secret: shopifySecret }),
                        });
                        if (r.ok) {
                          setShopifySecret("");
                          setShopifyConfig(
                            await (await fetch("/api/shopify/config")).json(),
                          );
                          setSuccess(
                            "Clé enregistrée. La synchronisation est prête.",
                          );
                        } else setError("Impossible d’enregistrer la clé.");
                      }}
                    >
                      <label>
                        Clé de signature affichée dans Shopify
                        <input
                          type="password"
                          autoComplete="off"
                          value={shopifySecret}
                          onChange={(e) => setShopifySecret(e.target.value)}
                          required
                          minLength={16}
                        />
                      </label>
                      <button className="primary">Enregistrer la clé</button>
                    </form>
                  </>
                )}
              </section>
            )}
            {tab === "Stock" && (
              <section className="panel">
                <div className="sectionhead">
                  <h2>
                    Articles en stock <span>{data.inventory.length}</span>
                  </h2>
                </div>
                <div className="tablewrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Article</th>
                        <th>Catégorie</th>
                        <th>Type</th>
                        <th>Quantité</th>
                        <th>Seuil d’alerte</th>
                        <th>État</th>
                        <th>Modifier</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.inventory.map((i) => (
                        <tr key={i.id}>
                          <td>{i.item}</td>
                          <td>{i.category}</td>
                          <td>
                            {i.category === "Pochettes vides" ? (
                              <select
                                aria-label={"Type de " + i.item}
                                value={blankStockType(i) || ""}
                                onChange={(e) => {
                                  if (e.target.value)
                                    mutate("PATCH", {
                                      kind: "inventory",
                                      id: i.id,
                                      blankType: e.target.value,
                                    });
                                }}
                              >
                                <option value="" disabled>
                                  À préciser
                                </option>
                                <option>2D</option>
                                <option>3D</option>
                              </select>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td>{i.quantity}</td>
                          <td>{i.minimum}</td>
                          <td>
                            <span
                              className={
                                i.quantity <= i.minimum ? "badge low" : "badge"
                              }
                            >
                              {i.quantity <= i.minimum
                                ? "À réapprovisionner"
                                : "Disponible"}
                            </span>
                          </td>
                          <td>
                            <button
                              className="smallbutton"
                              onClick={() => {
                                const value = prompt(
                                  "Nouvelle quantité pour " + i.item,
                                  String(i.quantity),
                                );
                                if (value !== null && /^\d+$/.test(value))
                                  mutate("PATCH", {
                                    kind: "inventory",
                                    id: i.id,
                                    quantity: Number(value),
                                  });
                              }}
                            >
                              Ajuster
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!data.inventory.length && (
                    <div className="empty">Aucun article enregistré.</div>
                  )}
                </div>
              </section>
            )}
            {tab === "Finances" && (
              <>
                {editingExpense && (
                  <section
                    className="panel formpanel"
                    key={editingExpense.id + ":" + editingExpense.revision}
                  >
                    <div className="sectionhead">
                      <h2>Modifier la charge</h2>
                      <button
                        className="textbutton"
                        disabled={savingExpense}
                        onClick={() => setEditingExpense(null)}
                      >
                        Fermer
                      </button>
                    </div>
                    <form className="entrygrid" onSubmit={saveExpense}>
                      <ExpenseFields expense={editingExpense} />
                      <button
                        className="primary submit"
                        disabled={savingExpense}
                      >
                        {savingExpense
                          ? "Enregistrement…"
                          : "Enregistrer les modifications"}
                      </button>
                    </form>
                  </section>
                )}
                <div className="financegrid finance-summary">
                  <Kpi
                    label="Ventes livrées"
                    value={money(
                      data.orders
                        .filter((o) => o.status === "Livrée")
                        .reduce((a, o) => a + o.amount, 0),
                    )}
                    featured
                  />
                  <Kpi
                    label="Charges"
                    value={money(expenseTotal)}
                    hint={
                      data.finance.autoCharges
                        ? "dont " + money(data.finance.autoCharges) + " de frais livreurs (auto)"
                        : undefined
                    }
                  />
                  <Kpi
                    label="Encaissement en cours"
                    value={money(data.finance.pendingCollection)}
                    hint="Espèces restant chez les livreurs"
                  />
                  <Kpi
                    label="Solde indicatif"
                    value={money(data.finance.indicativeBalance)}
                    hint={
                      "Solde initial inclus : " +
                      money(data.finance.openingBalance)
                    }
                  />
                </div>
                <p className="muted">
                  Solde indicatif = solde initial + encaissements reçus + autres
                  rentrées (déjà reçues) − charges.
                  Les frais TAWSSIL (33 DH par colis livré) sont ajoutés
                  automatiquement aux charges dès que la commande est encaissée ;
                  le virement est alors compté avant déduction des frais, le solde
                  reste donc exact. Les encaissements en cours seront intégrés
                  une fois reçus.
                </p>
                <div className="dashgrid">
                  <Breakdown
                    title="Charges par catégorie"
                    rows={Object.entries(
                      [...data.expenses, ...(data.autoExpenses || [])].reduce(
                        (a, e) => (
                          (a[e.category] = (a[e.category] || 0) + e.amount),
                          a
                        ),
                        {} as Record<string, number>,
                      ),
                    ).sort((a, b) => b[1] - a[1])}
                    currency
                  />
                  <Breakdown
                    title="Charges par libellé"
                    rows={chargesByLabel([
                      ...data.expenses,
                      ...(data.autoExpenses || []).map((e) => ({
                        ...e,
                        label: e.label.split(" · ")[0],
                      })),
                    ])}
                    currency
                  />
                  <section className="panel">
                    <h2>Dernières charges</h2>
                    {(data.autoExpenses || [])
                      .slice()
                      .sort((a, b) => String(b.operationDate).localeCompare(String(a.operationDate)))
                      .map((e) => (
                        <div className="row" key={e.id}>
                          <span>
                            {e.label}
                            <small>
                              {e.category} · automatique (commande encaissée)
                              {e.operationDate ? " · " + day(e.operationDate + "T12:00:00") : ""}
                            </small>
                          </span>
                          {feeEdit?.id === e.id ? (
                            <form
                              className="expense-actions"
                              onSubmit={(ev) => {
                                ev.preventDefault();
                                void feeAction(e, { amount: Number(feeEdit.value) }, "Frais modifiés : " + money(Number(feeEdit.value)) + ".");
                              }}
                            >
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                autoFocus
                                style={{ width: 90 }}
                                value={feeEdit.value}
                                onChange={(ev) => setFeeEdit({ id: e.id, value: ev.target.value })}
                              />
                              <button className="textbutton" disabled={feeBusy}>
                                Enregistrer
                              </button>
                              <button type="button" className="textbutton" onClick={() => setFeeEdit(null)}>
                                Annuler
                              </button>
                            </form>
                          ) : (
                            <span className="expense-actions">
                              <strong>{money(e.amount)}</strong>
                              {data.canEditExpense && (
                                <button
                                  className="textbutton"
                                  disabled={feeBusy}
                                  onClick={() => setFeeEdit({ id: e.id, value: String(e.amount) })}
                                >
                                  Modifier
                                </button>
                              )}
                              {data.canDeleteExpense && (
                                <button
                                  className="textbutton delete-button"
                                  disabled={feeBusy}
                                  onClick={() =>
                                    confirm("Supprimer la charge « " + e.label + " » de " + money(e.amount) + " ?") &&
                                    void feeAction(e, { hidden: true }, "Charge supprimée.")
                                  }
                                >
                                  Supprimer
                                </button>
                              )}
                            </span>
                          )}
                        </div>
                      ))}
                    {data.expenses
                      .slice()
                      .reverse()
                      .map((e) => (
                        <div className="row" key={e.id}>
                          <span>
                            {e.label}
                            <small>
                              {e.category} ·{" "}
                              {e.operationDate
                                ? "Opération du " +
                                  day(e.operationDate + "T12:00:00")
                                : "Date d’opération à renseigner"}
                            </small>
                          </span>
                          <span className="expense-actions">
                            <strong>{money(e.amount)}</strong>
                            {data.canEditExpense && (
                              <button
                                className="textbutton"
                                disabled={
                                  savingExpense || removingExpense !== null
                                }
                                onClick={() => {
                                  setEditingExpense(e);
                                  setForm("");
                                  setError("");
                                }}
                              >
                                Modifier
                              </button>
                            )}
                            {data.canDeleteExpense && (
                              <button
                                className="textbutton delete-button"
                                disabled={
                                  savingExpense || removingExpense !== null
                                }
                                onClick={() => removeExpense(e)}
                              >
                                Supprimer
                              </button>
                            )}
                          </span>
                        </div>
                      ))}
                    {!data.expenses.length && (
                      <p className="muted">Aucune charge enregistrée.</p>
                    )}
                  </section>
                </div>
              </>
            )}
            {["Finances", "Stock"].includes(tab) && (
              <WorkflowPanel
                finance={data.finance}
                tab={tab}
                orders={data.orders}
                inventory={data.inventory}
                onChanged={refresh}
                onNavigate={go}
              />
            )}
            {tab === "Finances" && (
              <Incomes
                canManage={!!data.canDeleteExpense}
                received={data.finance.otherIncome}
                planned={data.finance.plannedIncome}
                onChanged={refresh}
              />
            )}
            {tab === "Finances" && <AssociateContributions />}
          </>
        )}
      </main>
      {ops.outdated && (
        <div className="update-bar" role="status">
          Nouvelle version de la plateforme disponible.
          <button onClick={() => window.location.reload()}>Actualiser</button>
        </div>
      )}
      {openRow && (
        <OrderDrawer row={openRow} ops={ops} onClose={() => setOpenOrder(null)} />
      )}
      {newOrder && (
        <NewOrder
          onClose={() => setNewOrder(false)}
          onCreated={(reference) => {
            setNewOrder(false);
            setSuccess("Commande " + reference + " créée.");
            void ops.reload();
          }}
        />
      )}
    </div>
  );
}
function Kpi({
  label,
  value,
  featured = false,
  hint,
}: {
  label: string;
  value: string;
  featured?: boolean;
  hint?: string;
}) {
  return (
    <div className={"kpi " + (featured ? "featured" : "")}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  );
}
/** Group charges by label (case/spacing-insensitive), largest first. */
function chargesByLabel(list: { label: string; amount: number }[]): [string, number][] {
  const groups = new Map<string, { name: string; total: number }>();
  for (const e of list) {
    const name = e.label.trim().replace(/\s+/g, " ") || "Sans libellé";
    const key = name.toLowerCase();
    const g = groups.get(key) || { name, total: 0 };
    g.total = Math.round((g.total + e.amount) * 100) / 100;
    groups.set(key, g);
  }
  return [...groups.values()].map((g): [string, number] => [g.name, g.total]).sort((a, b) => b[1] - a[1]);
}
function Breakdown({
  title,
  rows,
  currency = false,
}: {
  title: string;
  rows: [string, number][];
  currency?: boolean;
}) {
  const max = Math.max(1, ...rows.map((x) => x[1]));
  return (
    <section className="panel breakdown">
      <h2>{title}</h2>
      {rows.length ? (
        rows.map(([name, n]) => (
          <div className="barrow" key={name}>
            <div>
              <span>{name}</span>
              <strong>{currency ? money(n) : n}</strong>
            </div>
            <div className="bar">
              <i style={{ width: (n / max) * 100 + "%" }} />
            </div>
          </div>
        ))
      ) : (
        <p className="muted">
          Les données apparaîtront ici après les premières ventes.
        </p>
      )}
    </section>
  );
}
