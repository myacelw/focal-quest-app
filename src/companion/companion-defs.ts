export type ItemSlot = 'hat' | 'aura' | 'room'

export interface CompanionPetDef {
  /** 主键，如 'pet-bunny'。不得含冒号（同步 uuid 反解依赖） */
  id: string
  nameKey: string
  image: string
  /** 可选微调：头饰垂直偏移（%，正值向下）与墨镜垂直位置（%，相对 512×512 画布顶部） */
  crownOffsetPct?: number
  glassesTopPct?: number
}

export const DEFAULT_PET_ID = 'pet-bunny'

/**
 * 9 只专属绘本风伙伴立绘：统一 512×512 透明画布、居中正脸、顶部留白供头饰精准对齐。
 */
export const COMPANION_PETS: readonly CompanionPetDef[] = [
  { id: 'pet-bunny', nameKey: 'comp.pet.bunny', image: '/companion/pets/pet-bunny.webp', crownOffsetPct: 0, glassesTopPct: 39.5 },
  { id: 'pet-parrot', nameKey: 'comp.pet.parrot', image: '/companion/pets/pet-parrot.webp', crownOffsetPct: 0, glassesTopPct: 39.4 },
  { id: 'pet-kitty', nameKey: 'comp.pet.kitty', image: '/companion/pets/pet-kitty.webp', crownOffsetPct: 0, glassesTopPct: 40.5 },
  { id: 'pet-puppy', nameKey: 'comp.pet.puppy', image: '/companion/pets/pet-puppy.webp', crownOffsetPct: 0, glassesTopPct: 38.5 },
  { id: 'pet-fox', nameKey: 'comp.pet.fox', image: '/companion/pets/pet-fox.webp', crownOffsetPct: 0, glassesTopPct: 41.5 },
  { id: 'pet-panda', nameKey: 'comp.pet.panda', image: '/companion/pets/pet-panda.webp', crownOffsetPct: 0, glassesTopPct: 39.5 },
  { id: 'pet-bear', nameKey: 'comp.pet.bear', image: '/companion/pets/pet-bear.webp', crownOffsetPct: 0, glassesTopPct: 39.0 },
  { id: 'pet-hamster', nameKey: 'comp.pet.hamster', image: '/companion/pets/pet-hamster.webp', crownOffsetPct: 0, glassesTopPct: 37.5 },
  { id: 'pet-lamb', nameKey: 'comp.pet.lamb', image: '/companion/pets/pet-lamb.webp', crownOffsetPct: 1.0, glassesTopPct: 45.5 },
]

export function getCompanionPet(id: string): CompanionPetDef | undefined {
  return COMPANION_PETS.find((p) => p.id === id)
}

export interface CompanionItemDef {
  /** 主键，如 'hat-santa'。不得含冒号（同步 uuid 反解依赖） */
  id: string
  slot: ItemSlot
  nameKey: string
  cost: number
  icon: string
  /** 默认自带（如基础糖果屋） */
  freeDefault?: boolean
  /** 欢迎礼/活动限定，不在商店售卖 */
  giftOnly?: boolean
}

export const COMPANION_ITEMS: readonly CompanionItemDef[] = [
  // 头饰
  { id: 'hat-santa', slot: 'hat', nameKey: 'comp.item.hat_santa', cost: 0, icon: '🎅', giftOnly: true },
  { id: 'hat-bow', slot: 'hat', nameKey: 'comp.item.hat_bow', cost: 1500, icon: '🎀' },
  { id: 'hat-star', slot: 'hat', nameKey: 'comp.item.hat_star', cost: 1800, icon: '⭐' },
  { id: 'hat-crown', slot: 'hat', nameKey: 'comp.item.hat_crown', cost: 2000, icon: '👑' },
  { id: 'hat-glasses', slot: 'hat', nameKey: 'comp.item.hat_glasses', cost: 2000, icon: '🕶️' },
  { id: 'hat-wizard', slot: 'hat', nameKey: 'comp.item.hat_wizard', cost: 2500, icon: '🧙' },
  // 光环
  { id: 'aura-stardust', slot: 'aura', nameKey: 'comp.item.aura_stardust', cost: 2500, icon: '✨' },
  { id: 'aura-frost', slot: 'aura', nameKey: 'comp.item.aura_frost', cost: 3000, icon: '❄️' },
  { id: 'aura-rainbow', slot: 'aura', nameKey: 'comp.item.aura_rainbow', cost: 3500, icon: '🌈' },
  { id: 'aura-flame', slot: 'aura', nameKey: 'comp.item.aura_flame', cost: 4000, icon: '🔥' },
  // 小屋主题
  { id: 'room-candy', slot: 'room', nameKey: 'comp.item.room_candy', cost: 0, icon: '🍬', freeDefault: true },
  { id: 'room-starlight', slot: 'room', nameKey: 'comp.item.room_starlight', cost: 3000, icon: '🌌' },
  { id: 'room-treehouse', slot: 'room', nameKey: 'comp.item.room_treehouse', cost: 3500, icon: '🌳' },
  { id: 'room-coral', slot: 'room', nameKey: 'comp.item.room_coral', cost: 3500, icon: '🪸' },
  { id: 'room-christmas', slot: 'room', nameKey: 'comp.item.room_christmas', cost: 4000, icon: '🎄' },
]

export function getCompanionItem(id: string): CompanionItemDef | undefined {
  return COMPANION_ITEMS.find((x) => x.id === id)
}

export interface CompanionEquip {
  hat?: string
  aura?: string
  room: string
}

export const DEFAULT_EQUIP: CompanionEquip = { room: 'room-candy' }
