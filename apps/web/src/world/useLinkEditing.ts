/**
 * Making and changing links in the world view: the link form's draft, links
 * drawn on the canvas, a link dropped on empty canvas, and the question before
 * a link grows a built factory.
 */
import {
  addFactory,
  addLink,
  fixedOverruns,
  holdCaps,
  scaleUp,
  updateLink,
  type LinkSpec,
  type Overrun,
  type World,
} from '@sps/world';
import { useCallback, useMemo, useState } from 'react';
import { SHOW_TRANSPORT } from '../flags';
import type { Catalog, WorldSummary } from '../solver/protocol';
import type { WorldStore } from '../store';
import { useToast } from '../ui/toasts';
import type { LinkDraft } from './LinkEditor';
import type { Tab } from './useWorldPanels';
import { productsOf, transportTiers } from './viewModel';
import type { CanvasActions } from './WorldCanvas';

/** A link dropped on empty canvas (see `CanvasActions.dropOnPane`), and the name typed for its new factory. */
export type Drop = { factory: string; side: 'in' | 'out'; item?: string; name: string };

export function useLinkEditing(props: {
  world: World;
  store: WorldStore;
  catalog: Catalog;
  summary: WorldSummary | undefined;
  onOpen(factoryId: string): void;
  setTab(tab: Tab): void;
}) {
  const { world, store, catalog, summary, onOpen, setTab } = props;
  const toast = useToast();
  const [draft, setDraft] = useState<LinkDraft>();
  const [drop, setDrop] = useState<Drop>();
  // The link a canvas drag just made, marked in the Links tab.
  const [drawn, setDrawn] = useState<string>();
  // BF-1 (A104): a link edit that grows a held built factory waits for a yes.
  const [grow, setGrow] = useState<{
    world: World;
    id: string;
    isNew: boolean;
    overruns: Overrun[];
  }>();

  /** What a held factory's links may take of a part: the last solve's cap, else its build mark's. */
  const capOf = (factory: string, item: string): number => {
    const solved = summary?.factories.find((f) => f.id === factory)?.heldCaps;
    if (solved) return solved.find((c) => c.item === item)?.rate ?? 0;
    const f = world.factories.find((x) => x.id === factory);
    return (f && holdCaps(f).get(item)) ?? 0;
  };
  /** Applies a link edit as one undo step; a new link is marked in the Links tab. */
  const commit = (next: World, added: string | undefined) => {
    store.getState().replaceWorld(next);
    if (added !== undefined) {
      setDrawn(added);
      setTab('Links');
    }
    setGrow(undefined);
    setDraft(undefined);
  };
  /** Saves the form's link. Throws on a bad spec; the editor shows the message. */
  const save = (spec: LinkSpec, id: string | undefined) => {
    const after =
      id === undefined ? addLink(world, spec) : { world: updateLink(world, id, spec), id };
    const overruns = fixedOverruns(world, after.world, capOf);
    if (overruns.length) return setGrow({ ...after, isNew: id === undefined, overruns });
    commit(after.world, id === undefined ? after.id : undefined);
  };
  /** Saves the link that waited, and grows the built factories it needs more from. */
  const proceedGrow = () => {
    if (!grow) return;
    const ids = grow.overruns.flatMap((o) => [o.factory, ...o.upstream]);
    commit(scaleUp(grow.world, ids), grow.isNew ? grow.id : undefined);
  };
  /** Opens the form on a link that exists. */
  const edit = (id: string) => {
    const link = world.links.find((l) => l.id === id);
    if (link) setDraft({ from: link.from, to: link.to, link });
  };

  /** A drawn link's spec: pull, on belts or pipes when transport shows. */
  const quickSpec = useCallback(
    (from: string, to: string, item: string): LinkSpec => {
      const kind = catalog.fluids.includes(item) ? 'pipe' : 'belt';
      const tier = transportTiers(catalog, kind)[0]?.tier;
      return {
        from,
        to,
        item,
        mode: { kind: 'pull' },
        ...(SHOW_TRANSPORT ? { transport: tier !== undefined ? { kind, tier } : { kind } } : {}),
      };
    },
    [catalog],
  );
  /** The part a drag carries: its port's, or the source's only product. */
  const dragPart = useCallback(
    (from: string, item: string | undefined) => {
      if (item !== undefined) return item;
      const products = productsOf(summary, from);
      return products.length === 1 ? products[0] : undefined;
    },
    [summary],
  );
  const actions = useMemo<CanvasActions>(
    () => ({
      openFactory: onOpen,
      setCollapsed: (id, c, nest) =>
        nest
          ? store.getState().setFactoryCollapsed(id, c)
          : store.getState().setGroupCollapsed(id, c),
      // A drag that knows its part makes the link at once (Pull); otherwise the form opens.
      connect: (from, to, item) => {
        const part = dragPart(from, item);
        if (part === undefined) {
          setDraft({ from, to });
          setDrawn(undefined);
          return;
        }
        try {
          setDrawn(store.getState().addLink(quickSpec(from, to, part)));
          setDraft(undefined);
          setTab('Links');
        } catch (e) {
          toast((e as Error).message);
        }
      },
      dropOnPane: (factory, side, item) => {
        const part = side === 'out' ? dragPart(factory, item) : item;
        setDrop({ factory, side, ...(part !== undefined ? { item: part } : {}), name: '' });
      },
    }),
    [onOpen, store, setTab, dragPart, quickSpec, toast],
  );
  /** Makes the dropped link's new factory, with the link in place when its part is known. */
  const createDropped = () => {
    if (!drop) return;
    try {
      const made = addFactory(world, drop.name);
      const [from, to] = drop.side === 'out' ? [drop.factory, made.id] : [made.id, drop.factory];
      if (drop.item === undefined) {
        store.getState().replaceWorld(made.world);
        setDraft({ from, to });
      } else {
        const linked = addLink(made.world, quickSpec(from, to, drop.item));
        store.getState().replaceWorld(linked.world);
        setDrawn(linked.id);
        setTab('Links');
      }
      setDrop(undefined);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return {
    actions,
    draft,
    setDraft,
    edit,
    save,
    drawn,
    drop,
    nameDrop: (name: string) => setDrop((d) => d && { ...d, name }),
    cancelDrop: () => setDrop(undefined),
    createDropped,
    grow,
    cancelGrow: () => setGrow(undefined),
    proceedGrow,
  };
}
