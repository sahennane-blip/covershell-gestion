"use client";
import React, { useState } from "react";
export default function ExtraItems() {
  const [items, setItems] = useState<
    {
      title: string;
      collection: string;
      model: string;
      type: string;
      quantity: number;
    }[]
  >([]);
  return (
    <div className="wide-field">
      <input type="hidden" name="extraItems" value={JSON.stringify(items)} />
      {items.map((l, i) => (
        <div className="entrygrid product-line" key={i}>
          {(["title", "collection", "model"] as const).map((k) => (
            <label key={k}>
              {
                {
                  title: "Artwork",
                  collection: "Collection",
                  model: "Modèle exact",
                }[k]
              }
              <input
                required
                value={l[k]}
                onChange={(e) =>
                  setItems(
                    items.map((x, j) =>
                      j === i ? { ...x, [k]: e.target.value } : x,
                    ),
                  )
                }
              />
            </label>
          ))}
          <label>
            Type
            <select
              value={l.type}
              onChange={(e) =>
                setItems(
                  items.map((x, j) =>
                    j === i ? { ...x, type: e.target.value } : x,
                  ),
                )
              }
            >
              <option>2D</option>
              <option>3D</option>
            </select>
          </label>
          <label>
            Quantité
            <input
              type="number"
              min="1"
              max="99"
              required
              value={l.quantity}
              onChange={(e) =>
                setItems(
                  items.map((x, j) =>
                    j === i ? { ...x, quantity: Number(e.target.value) } : x,
                  ),
                )
              }
            />
          </label>
          <button
            type="button"
            className="smallbutton"
            onClick={() => setItems(items.filter((_, j) => j !== i))}
          >
            Retirer ce produit
          </button>
        </div>
      ))}
      <button
        type="button"
        className="smallbutton"
        onClick={() =>
          setItems([
            ...items,
            {
              title: "",
              collection: "Hors collection",
              model: "",
              type: "3D",
              quantity: 1,
            },
          ])
        }
      >
        Ajouter un autre produit à cette commande
      </button>
    </div>
  );
}
