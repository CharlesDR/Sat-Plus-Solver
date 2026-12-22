/** The world view's toolbar: item trace, miner fluids, status and the world's actions. */
import { MINER_SUPPORT_NAME, unwiredMinerNeeds, wireMinerSupport, type World } from '@sps/world';
import { useId } from 'react';
import { offBuildText } from '../build/build';
import type { useItemLookup } from '../controls/itemRows';
import { SolvingNote } from '../SolvingNote';
import type { WorldSummary } from '../solver/protocol';
import type { WorldStore } from '../store';
import { MoreMenu } from '../ui/Menu';
import { StatusChip } from '../ui/StatusChip';
import { useToast } from '../ui/toasts';
import type { WorldPlanState } from '../useWorldPlan';
import { traceableItems, worldStatus } from './viewModel';

/** The traced item, and what its field says while it is typed. */
export interface Trace {
  item: string | undefined;
  text: string;
}

export function WorldToolbar(props: {
  world: World;
  store: WorldStore;
  plan: WorldPlanState;
  summary: WorldSummary | undefined;
  items: ReturnType<typeof useItemLookup>;
  itemName(id: string): string;
  trace: Trace;
  setTrace(trace: Trace): void;
}) {
  const { world, store, plan, summary, items, itemName, trace, setTrace } = props;
  const toast = useToast();
  const traceId = useId();
  // Miner fluid supplied from outside (A69) that no Miner support link brings in yet (A71).
  const unwired = summary ? unwiredMinerNeeds(world, summary).length : 0;
  return (
    <div className="controls row toolbar">
      <label>
        Trace item
        <input
          list={traceId}
          value={trace.text}
          placeholder="Pick an item…"
          onChange={(e) => {
            const text = e.target.value;
            const found = items.find(text);
            setTrace({ item: found || text.trim() === '' ? found?.id : trace.item, text });
          }}
        />
      </label>
      <datalist id={traceId}>
        {(summary ? traceableItems(summary) : []).map((id) => (
          <option key={id} value={itemName(id)} />
        ))}
      </datalist>
      {trace.item !== undefined && (
        <button type="button" onClick={() => setTrace({ item: undefined, text: '' })}>
          Clear trace
        </button>
      )}
      {unwired > 0 && summary && (
        <button
          type="button"
          data-help="fix-miner-fluids"
          onClick={() => {
            const out = wireMinerSupport(world, summary);
            store.getState().replaceWorld(out.world);
            toast(
              `Linked ${out.links.length} miner ${out.links.length === 1 ? 'fluid' : 'fluids'} from ${MINER_SUPPORT_NAME}.`,
            );
          }}
        >
          {world.factories.some((f) => f.name === MINER_SUPPORT_NAME && !f.parentId)
            ? `Link ${MINER_SUPPORT_NAME} (${unwired})`
            : `Add ${MINER_SUPPORT_NAME} factory`}
        </button>
      )}
      {summary && (
        <span data-testid="world-status" title="World status">
          <StatusChip {...worldStatus(summary)} />
        </span>
      )}
      {summary && offBuildText(summary.factories) && (
        <span className="chip build-count" role="status">
          {offBuildText(summary.factories)}
        </span>
      )}
      {plan.kind === 'solving' ? (
        <SolvingNote progress={plan.progress} what="the world" />
      ) : (
        <span className="hint" role="status">
          {plan.kind === 'done' ? `World solved in ${Math.round(plan.outcome.ms)} ms.` : ''}
        </span>
      )}
      {/* Power actions sit in a menu, not in prime position (UX-10). */}
      <MoreMenu label="More world actions" className="world-more">
        <div className="menu-actions">
          <button
            type="button"
            disabled={plan.kind !== 'done' || !summary?.factories.length}
            data-help="mark-all-built"
            onClick={() => {
              if (!summary) return;
              const skipped = store
                .getState()
                .markAllBuilt(summary.factories, new Date().toISOString());
              toast(
                skipped.length
                  ? `Marked every factory as built except ${skipped.length} with no plan.`
                  : 'Marked every factory as built.',
              );
            }}
          >
            Mark every factory as built
          </button>
        </div>
      </MoreMenu>
    </div>
  );
}
