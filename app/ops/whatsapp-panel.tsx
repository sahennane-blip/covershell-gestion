"use client";
import React, { useState } from "react";
import { MessageCircle, Copy, RotateCcw, Check } from "lucide-react";
import {
  confirmationMessage,
  whatsappUrl,
  priceBreakdown,
  OUTSIDE_CASA_FEE,
} from "@/lib/whatsapp";
import { dateTime, type Item, type Row } from "./shared";
import type { Ops } from "./use-ops";

/** Editable WhatsApp confirmation message + one-click send. */
export default function WhatsAppPanel({
  row,
  items,
  ops,
  defaultOpen,
}: {
  row: Row;
  items: Item[];
  ops: Ops;
  defaultOpen: boolean;
}) {
  const { order, flow } = row;
  const initial = () => confirmationMessage(order, items);
  const [text, setText] = useState(initial);
  const [open, setOpen] = useState(defaultOpen);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const url = whatsappUrl(order.phone, text);
  const price = priceBreakdown(order);
  const [fixing, setFixing] = useState(false);
  const addFee = async () => {
    if (!flow || fixing) return;
    setFixing(true);
    setError("");
    try {
      await ops.act(flow, "setShipping", { shippingFee: OUTSIDE_CASA_FEE });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Mise à jour impossible.");
    } finally {
      setFixing(false);
    }
  };

  const send = () => {
    if (!url) return;
    // Open first (direct click), then record it in the history.
    window.open(url, "_blank", "noopener");
    if (flow)
      ops.act(flow, "waMessage", { text }).catch((e) =>
        setError(e instanceof Error ? e.message : "Historique non enregistré."),
      );
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copie impossible : sélectionnez le texte manuellement.");
    }
  };

  return (
    <details
      className="drawer-section wa-panel"
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary>
        <MessageCircle size={16} /> Message WhatsApp de confirmation
        {flow?.waSentAt && (
          <span className="pill tone-green">
            Envoyé {flow.waCount && flow.waCount > 1 ? `×${flow.waCount}` : ""} ·{" "}
            {dateTime(flow.waSentAt)}
          </span>
        )}
      </summary>
      {price.feeMissing && (
        <div className="fee-warning">
          <span>
            ⚠ Adresse hors Casablanca ({order.city || "ville ?"}) mais livraison
            «&nbsp;{order.shippingTitle || "Casablanca"}&nbsp;» à 0&nbsp;DH.
          </span>
          <button className="smallbutton" disabled={fixing} onClick={addFee}>
            +{OUTSIDE_CASA_FEE} DH livraison
          </button>
        </div>
      )}
      <textarea
        className="wa-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={16}
        dir="auto"
      />
      {error && <p className="alert">{error}</p>}
      {!url && (
        <p className="alert">
          Numéro de téléphone manquant ou invalide : corrigez-le via « Modifier ».
        </p>
      )}
      <div className="button-row">
        <button className="primary wa-send" disabled={!url} onClick={send}>
          <MessageCircle size={16} /> Envoyer sur WhatsApp
        </button>
        <button className="ghost" onClick={copy}>
          {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copié" : "Copier"}
        </button>
        <button className="ghost" onClick={() => setText(initial())} title="Revenir au modèle">
          <RotateCcw size={15} /> Modèle
        </button>
      </div>
      <p className="muted">
        WhatsApp s’ouvre sur la conversation du client avec ce message : appuyez sur
        Envoyer dans WhatsApp.
      </p>
    </details>
  );
}
