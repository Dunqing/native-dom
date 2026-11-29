// Wrappers of a detached tree, which its document holds weakly (docs/design/node-lifetime.md,
// "Wrappers of detached trees").
//
// A document holds the wrapper of every connected node strongly. Once a tree is detached and
// the document sweeps it, the tree's wrappers move into one group: the group holds them
// strongly, each of them holds the group (`Node._lifetimeGroup`), and the document keeps only
// a `WeakRef` to the group, with each wrapper's position in it. So the wrappers live as long as script reaches any one of them, and
// go together: a node never loses its wrapper, with its expandos and listeners, while
// another wrapper of its tree lives. When the group is collected, its finalizer clears the
// trees' wrapper marks and native-core frees what nothing else keeps.
//
// Groups whose trees were joined (a sweep found both in one tree) link to each other, so
// they too live and die together. Inserting a grouped node, or into a grouped parent,
// dissolves the group: its wrappers go back to strong entries until a later sweep.
//
// Most detached trees with one wrapper are a node a script created or removed by itself, so
// such a wrapper skips the group: the document refers to it weakly and registers it for
// finalization itself, and it gets a group of its own only when another wrapper joins it.

/** The document that holds a group's wrappers. */
export interface WrapperGroupOwner {
  _dissolveWrapperGroup(group: WrapperGroup, node: object): void;
}

export class WrapperGroup {
  readonly document: WrapperGroupOwner;
  /** The group's wrappers, at the positions of their ids in `ids`. */
  readonly nodes: object[];
  /**
   * The JavaScript ids of the group's nodes: what its finalizer gets once the group and its
   * wrappers are gone.
   */
  readonly ids: number[];
  /** The document's store when the group was made; a replaced store ignores the group. */
  readonly epoch: number;
  /** How the document refers to the group, from the slot of each of its nodes. */
  readonly ref: WeakRef<WrapperGroup>;
  /** Groups joined with this one. */
  links: WrapperGroup[] | null = null;
  dissolved = false;
  /**
   * Set on the one group a document gives every wrapper alone in its tree: such a wrapper has
   * no group object of its own, and the document refers to it and registers it directly.
   */
  readonly single: boolean;

  constructor(
    document: WrapperGroupOwner,
    nodes: object[],
    ids: number[],
    epoch: number,
    single = false
  ) {
    this.document = document;
    this.single = single;
    this.nodes = nodes;
    this.ids = ids;
    this.epoch = epoch;
    this.ref = new WeakRef(this);
  }

  link(other: WrapperGroup): void {
    if (other === this) {
      return;
    }
    (this.links ??= []).push(other);
    (other.links ??= []).push(this);
  }
}
