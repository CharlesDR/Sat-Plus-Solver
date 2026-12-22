/**
 * The world view, the app's home (PLAN M8): the canvas, item trace, the link
 * editor and the panels.
 */
import { MW_ITEM_ID } from '@sps/data';
import type { LayoutEngine } from '@sps/graph';
import type { World } from '@sps/world';
import { lazy, Suspense, useCallback, useState } from 'react';
import { useItemLookup } from '../controls/itemRows';
import { DiagnosticsList, useNames } from '../Diagnostics';
import { worldDiagnostics, type Fix } from '../diagnostics';
import { ErrorBoundary } from '../ErrorBoundary';
import type { Catalog, WorldAction, WorldSummary } from '../solver/protocol';
import type { SolveOutcome } from '../solver/client';
import type { WorldStore } from '../store';
import { PlusIcon } from '../ui/icons';
import type { WorldPlanState } from '../useWorldPlan';
import { DropPrompt, isUnplanned, StartHere, type StartActions } from './CanvasOverlays';
import { GrowDialog } from './GrowDialog';
import { LinkEditor } from './LinkEditor';
import { useLinkEditing } from './useLinkEditing';
import { useWorldGraphs } from './useWorldGraphs';
import { useWorldPanels } from './useWorldPanels';
import { WorldPanels } from './WorldPanels';
import { WorldToolbar, type Trace } from './WorldToolbar';

// U3: the canvas (React Flow) loads once there is a world to draw.
const WorldCanvas = lazy(() => import('./WorldCanvas').then((m) => ({ default: m.WorldCanvas })));

export function WorldView(props: {
  world: World;
  store: WorldStore;
  catalog: Catalog;
  layout: LayoutEngine;
  plan: WorldPlanState;
  onOpen(factoryId: string): void;
  onSizePower(factoryId: string): void;
  run(action: WorldAction): Promise<SolveOutcome | null>;
  start: StartActions;
}) {
  const { world, store, catalog, layout, plan, onOpen, onSizePower, start } = props;
  const [trace, setTrace] = useState<Trace>({ item: undefined, text: '' });
  const [newName, setNewName] = useState('');
  const items = useItemLookup(catalog.items);
  const itemName = useCallback(
    (id: string) => (id === MW_ITEM_ID ? 'Power (MW)' : items.name(id)),
    [items],
  );
  const names = useNames(catalog, world);
  const summary: WorldSummary | undefined =
    plan.kind === 'done'
      ? plan.outcome.world
      : plan.kind === 'solving'
        ? plan.previous?.world
        : undefined;
  const { structure, traced } = useWorldGraphs(world, summary, itemName, trace.item);
  const panels = useWorldPanels();
  const links = useLinkEditing({ world, store, catalog, summary, onOpen, setTab: panels.setTab });
  const { draft, drop, grow } = links;

  const fix = (f: Fix) => {
    if (f.kind === 'open-factory') onOpen(f.factory);
    else if (f.kind === 'remove-link') store.getState().removeLink(f.link);
    else if (f.kind === 'show-nodes') panels.showTab('Nodes');
    else if (f.kind === 'edit-link') {
      links.edit(f.link);
      panels.setTab('Links');
    }
  };
  /** Adds a factory named as typed, and returns its id. */
  const addNamed = () => {
    const id = store.getState().addFactory(newName);
    setNewName('');
    return id;
  };

  return (
    <div className="world" aria-busy={plan.kind === 'solving'}>
      <WorldToolbar
        world={world}
        store={store}
        plan={plan}
        summary={summary}
        items={items}
        itemName={itemName}
        trace={trace}
        setTrace={setTrace}
      />
      {plan.kind === 'error' && (
        <p className="error" role="alert">
          World solve failed: {plan.message}
        </p>
      )}
      {summary && (
        <DiagnosticsList
          label="World diagnostics"
          views={worldDiagnostics(summary.diagnostics, names)}
          onFix={fix}
        />
      )}
      {/* Docked above the canvas, not floating over its nodes (B3); the one Add entry (UX-8). */}
      <div className="canvas-head">
        <form
          className="add-factory"
          onSubmit={(e) => {
            e.preventDefault();
            addNamed();
          }}
        >
          <input
            aria-label="New factory name"
            placeholder="New factory name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button type="submit" className="primary">
            <PlusIcon /> Add factory
          </button>
        </form>
      </div>
      <div className="canvas-wrap">
        {structure && traced && (
          <ErrorBoundary what="the world canvas" resetKey={structure}>
            <Suspense fallback={null}>
              <WorldCanvas
                engine={layout}
                graph={structure}
                traced={traced}
                actions={links.actions}
              />
            </Suspense>
          </ErrorBoundary>
        )}
        {drop && (
          <DropPrompt
            world={world}
            drop={drop}
            itemName={itemName}
            onName={links.nameDrop}
            onCreate={links.createDropped}
            onCancel={links.cancelDrop}
          />
        )}
        {isUnplanned(world) && !drop && (
          <StartHere
            empty={world.factories.length === 0}
            onCreate={() => onOpen(addNamed())}
            start={start}
          />
        )}
      </div>
      {draft && (
        <LinkEditor
          key={`${draft.link?.id ?? 'new'}:${draft.from}:${draft.to}:${draft.item ?? ''}`}
          world={world}
          summary={summary}
          catalog={catalog}
          draft={draft}
          onSave={links.save}
          onCancel={() => links.setDraft(undefined)}
        />
      )}
      {grow && (
        <GrowDialog
          overruns={grow.overruns}
          factoryName={names.factory}
          itemName={itemName}
          onCancel={links.cancelGrow}
          onProceed={links.proceedGrow}
        />
      )}
      <WorldPanels
        panels={panels}
        world={world}
        store={store}
        catalog={catalog}
        summary={summary}
        busy={plan.kind === 'solving'}
        names={names}
        itemName={itemName}
        traceItem={trace.item}
        onTrace={(item) => setTrace({ item, text: item === undefined ? '' : itemName(item) })}
        drawn={links.drawn}
        onDraft={links.setDraft}
        onEditLink={links.edit}
        onOpen={onOpen}
        onSizePower={onSizePower}
        run={props.run}
      />
    </div>
  );
}
