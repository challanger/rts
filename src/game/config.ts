import type { ResourceKind, ResourceType } from '../core/types';

export const TEAM_COLORS = [0x3a7bd5, 0xd53a3a, 0x3ab56a, 0xe0b030, 0x9b59b6, 0xe67e22, 0x1abc9c, 0xe84393];

export const RESOURCE_COLOR: Record<ResourceType, number> = {
  wood: 0x8b5a2b,
  gold: 0xffd23a,
  stone: 0xa0a4aa,
  food: 0xd8264a,
};

export const MINIMAP_KIND_COLOR: Record<ResourceKind, number> = {
  tree: 0x1f5a28,
  stone: 0xa0a4aa,
  gold: 0xffd23a,
  berries: 0xd8264a,
  fish: 0xdfe9f3,
};

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2.5;
/** Max movement (px) for a press to count as a tap/click rather than a drag. */
export const TAP_SLOP = 12;
