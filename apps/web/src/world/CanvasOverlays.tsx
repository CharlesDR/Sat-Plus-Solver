/** What the world canvas shows over itself: a dropped link's name prompt, and the start cards. */
import type { World } from '@sps/world';
import type { Drop } from './useLinkEditing';

/** What the empty-world start screen offers besides opening a factory (N7). */
export interface StartActions {
  sample(): void;
  importFile(): void;
}

/** Asks for the name of the new factory at the end of a link dropped on empty canvas. */
export function DropPrompt(props: {
  world: World;
  drop: Drop;
  itemName(id: string): string;
  onName(name: string): void;
  onCreate(): void;
  onCancel(): void;
}) {
  const { world, drop, itemName, onName, onCreate, onCancel } = props;
  return (
    <form
      className="canvas-overlay drop-prompt pane-in"
      aria-label="New factory for this link"
      onSubmit={(e) => {
        e.preventDefault();
        onCreate();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
    >
      <p>
        New factory {drop.side === 'out' ? 'taking' : 'making'}{' '}
        {drop.item !== undefined ? itemName(drop.item) : 'a part'}{' '}
        {drop.side === 'out' ? 'from' : 'for'}{' '}
        {world.factories.find((f) => f.id === drop.factory)?.name}
      </p>
      <input
        aria-label="Factory name"
        placeholder={`Factory ${world.factories.length + 1}`}
        value={drop.name}
        autoFocus
        onChange={(e) => onName(e.target.value)}
      />
      <div className="row">
        <button type="submit" className="primary">
          Create factory
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** A new world: nothing to plan until a factory gets a target or a link. */
export const isUnplanned = (world: World): boolean =>
  world.links.length === 0 && world.factories.every((f) => f.request.targets.length === 0);

export function StartHere(props: { empty: boolean; onCreate(): void; start: StartActions }) {
  const { empty, onCreate, start } = props;
  return (
    <div
      // Centred on an empty canvas; beside the cards once there are some.
      className={`canvas-overlay canvas-hint${empty ? ' centred' : ''}`}
      role="group"
      aria-label="Start here"
    >
      <p>
        <strong>Start here.</strong>{' '}
        {empty
          ? 'Create a factory, then pick what it makes.'
          : 'Open a factory and add a target to plan it.'}{' '}
        Drag from one factory’s right edge to another’s left edge to link them.
      </p>
      <div className="start-cards">
        <button type="button" onClick={onCreate}>
          <strong>Create a factory</strong>
          <span>Add one and pick what it makes.</span>
        </button>
        <button type="button" onClick={start.sample}>
          <strong>Open the sample world</strong>
          <span>Four linked factories.</span>
        </button>
        <button type="button" onClick={start.importFile}>
          <strong>Import a file</strong>
          <span>A world (.json) or Modeler (.sfmd) file.</span>
        </button>
      </div>
    </div>
  );
}
