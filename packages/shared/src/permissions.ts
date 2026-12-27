export const ROLES = ["admin", "member", "guest"] as const;
export type Role = (typeof ROLES)[number];

const RULES = {
  "workspace.settings": ["admin"],
  "members.manage": ["admin"],
  "members.invite": ["admin"],
  "guests.invite": ["admin", "member"],
  "guests.approve": ["admin", "member"],
  "guests.remove": ["admin", "member"],
  "desk.claim": ["admin", "member"],
  "call.muteOthers": ["admin", "member"],
  announce: ["admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof RULES;

export const can = (role: Role, action: Action) => (RULES[action] as readonly Role[]).includes(role);
