import { Fragment, useCallback, useEffect, useState } from "react";
import { featuresIn } from "../features/registry";
import type { PanelRegistry, ShellContext } from "../features/panelContext";
import { withPanel } from "./panelOpenState";
import { SideMenu } from "./SideMenu";

export interface SideMenuCommand {
  open: boolean;
  panelId?: string;
  key: number;
}

/**
 * Renders the registered side panels inside the collapsed side menu. Open/closed
 * state lives here, outside SideMenu, so it survives the menu closing.
 */
export function PanelHost({
  registry,
  ctx,
  menuCommand = null,
}: {
  registry: PanelRegistry;
  ctx: ShellContext;
  menuCommand?: SideMenuCommand | null;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [open, setOpenIds] = useState<ReadonlySet<string>>(() => new Set());
  const isOpen = useCallback((id: string) => open.has(id), [open]);
  const setOpen = useCallback((id: string, next: boolean) => {
    setOpenIds((prev) => withPanel(prev, id, next));
  }, []);

  useEffect(() => {
    if (!menuCommand) return;
    setMenuOpen(menuCommand.open);
    if (menuCommand.panelId) {
      setOpenIds((prev) => withPanel(prev, menuCommand.panelId!, menuCommand.open));
    }
  }, [menuCommand]);

  const panelCtx = { ...ctx, isOpen, setOpen };
  return (
    <SideMenu open={menuOpen} onOpenChange={setMenuOpen}>
      {featuresIn(registry, "side").map((f) => (
        <Fragment key={f.id}>{f.render(panelCtx)}</Fragment>
      ))}
    </SideMenu>
  );
}
