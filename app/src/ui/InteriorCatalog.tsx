import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type House } from "../net/api";
import type { HouseDoor } from "../scene/HouseDoors";
import { HouseEditor } from "./HouseEditor";
import { HouseSiteLinks, HouseSiteWindow } from "./HouseSiteWindow";
import { useHouseSite } from "./useHouseSite";
import { merchantStanding } from "./merchantStanding";
import { ProductCard, useSelectedProduct } from "./ProductCard";
import { findCardListing, productSelection, type CardListing } from "./ProductCardModel";

/**
 * Screen-space house panel. Identity, welcome, decor and catalog are resolved
 * server-side from the property binding at runtime; nothing is baked into the
 * scene. Edit controls appear only when the server says canEdit, and every
 * write is re-checked by the server anyway. Clicking a product in the room
 * (ProductDisplays onSelect) or a listing name here opens a read-only card.
 * The merchant's own app or website opens over the room (HouseSiteWindow).
 */
export function InteriorCatalog({ door, onHouse }: { door: HouseDoor; onHouse?: (h: House | null) => void }) {
  const [house, setHouse] = useState<House | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    let alive = true;
    api
      .house(door.propertyId)
      .then((r) => {
        if (!alive) return;
        setHouse(r.house);
        setCanEdit(r.canEdit);
        setError(null);
        onHouse?.(r.house);
      })
      .catch((e) => {
        if (!alive) return;
        setError(e instanceof ApiError ? `${e.code}: ${e.message}` : "load failed");
        // Fail closed: the 3D room must not keep drawing a previous visit's listings.
        onHouse?.(null);
      });
    return () => {
      alive = false;
    };
  }, [door.propertyId, onHouse]);

  useEffect(() => {
    setHouse(null);
    setCanEdit(false);
    return load();
  }, [load]);

  // A selection never outlives the house it was made in.
  useEffect(() => () => productSelection.clear(), [door.propertyId]);
  // Nor does the shared house snapshot the 3D room reads (useHouseSnapshot).
  useEffect(() => () => onHouse?.(null), [door.propertyId, onHouse]);
  const selectedId = useSelectedProduct(door.propertyId);

  const profile = house?.profile;
  const featured = new Set(profile?.display.featuredListingIds ?? []);
  const listings = [...(house?.listings ?? [])].sort((a, b) => Number(featured.has(b.id)) - Number(featured.has(a.id)));
  const site = useHouseSite(house);
  const name = house?.merchantName ?? house?.ownerName ?? door.label;
  const accent = profile?.decor.accent ?? door.trim;
  const selected = findCardListing((house?.listings ?? []) as readonly CardListing[], selectedId);

  return (<>
    <div className="catalog-overlay" aria-label="House panel" data-testid="house-panel" style={{ borderColor: accent }}>
      <div className="catalog-overlay__head">
        <strong data-testid="house-name">{name}</strong>
        <small>
          {house ? merchantStanding(house) : "…"}
          {" · "}
          {canEdit ? "you own this house" : "visitor · read-only"}
        </small>
      </div>
      {error && <p className="catalog-overlay__error" role="alert">{error}</p>}
      {!house && !error && <p className="catalog-overlay__hint">Loading the owner's house…</p>}
      {profile?.welcome && <p className="catalog-overlay__welcome" data-testid="house-welcome">{profile.welcome}</p>}
      <ul>
        {listings.map((o) => (
          <li key={o.id} className={featured.has(o.id) ? "is-featured" : undefined}>
            <button type="button" className="catalog-overlay__view" onClick={() => productSelection.select(door.propertyId, o.id)} aria-label={`View ${o.name}`}>
              {o.name}
            </button>
            <span>
              {(o.priceMinor / 100).toFixed(2)} {o.currency}
            </span>
          </li>
        ))}
      </ul>
      {selected && <ProductCard listing={selected} onClose={productSelection.clear} />}
      <HouseSiteLinks sites={site.sites} onShow={site.show} />
      <p className="catalog-overlay__hint">Nothing is bought in this room. A site opened here has its own prices and payments.</p>
      {canEdit && house && <HouseEditor house={house} onSaved={load} />}
    </div>
    {site.open && <HouseSiteWindow site={site.open} name={name} onClose={site.close} />}
  </>);
}
