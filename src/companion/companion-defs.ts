export type ItemSlot = 'hat' | 'face' | 'body' | 'aura' | 'room'

export interface CompanionPetDef {
  /** 主键，如 'pet-bunny'。不得含冒号（同步 uuid 反解依赖） */
  id: string
  nameKey: string
  image: string
  /** 头围宽度比例（相对基准头宽），用于等比缩放帽子/墨镜并向中心收拢侧边发卡 */
  headScale?: number
  /** 可选微调：头饰垂直偏移（%，正值向下）与墨镜/胸针垂直位置（%，相对 512×512 画布顶部） */
  crownOffsetPct?: number
  glassesTopPct?: number
  chestTopPct?: number
}

export const DEFAULT_PET_ID = 'pet-bunny'

/**
 * 9 只专属绘本风伙伴立绘：统一 512×512 透明画布、居中正脸、顶部留白供头饰精准对齐。
 */
export const COMPANION_PETS: readonly CompanionPetDef[] = [
  { id: 'pet-bunny', nameKey: 'comp.pet.bunny', image: '/companion/pets/pet-bunny.webp', headScale: 0.96, crownOffsetPct: 1.0, glassesTopPct: 39.5, chestTopPct: 71.0 },
  { id: 'pet-parrot', nameKey: 'comp.pet.parrot', image: '/companion/pets/pet-parrot.webp', headScale: 0.86, crownOffsetPct: 1.5, glassesTopPct: 39.4, chestTopPct: 68.0 },
  { id: 'pet-kitty', nameKey: 'comp.pet.kitty', image: '/companion/pets/pet-kitty.webp', headScale: 0.96, crownOffsetPct: 1.0, glassesTopPct: 40.5, chestTopPct: 67.0 },
  { id: 'pet-puppy', nameKey: 'comp.pet.puppy', image: '/companion/pets/pet-puppy.webp', headScale: 0.90, crownOffsetPct: 1.0, glassesTopPct: 38.5, chestTopPct: 71.0 },
  { id: 'pet-fox', nameKey: 'comp.pet.fox', image: '/companion/pets/pet-fox.webp', headScale: 0.98, crownOffsetPct: 1.0, glassesTopPct: 41.5, chestTopPct: 67.0 },
  { id: 'pet-capybara', nameKey: 'comp.pet.capybara', image: '/companion/pets/pet-capybara.webp', headScale: 0.96, crownOffsetPct: 1.0, glassesTopPct: 38.5, chestTopPct: 68.0 },
  { id: 'pet-bear', nameKey: 'comp.pet.bear', image: '/companion/pets/pet-bear.webp', headScale: 0.94, crownOffsetPct: 1.0, glassesTopPct: 39.0, chestTopPct: 68.0 },
  { id: 'pet-hamster', nameKey: 'comp.pet.hamster', image: '/companion/pets/pet-hamster.webp', headScale: 0.96, crownOffsetPct: 1.0, glassesTopPct: 38.0, chestTopPct: 68.0 },
  { id: 'pet-lamb', nameKey: 'comp.pet.lamb', image: '/companion/pets/pet-lamb.webp', headScale: 1.00, crownOffsetPct: 2.0, glassesTopPct: 45.0, chestTopPct: 73.0 },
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
  /** 贴纸 / 主题图片路径 */
  image?: string
  /** 默认自带（如基础糖果屋） */
  freeDefault?: boolean
  /** 欢迎礼/活动限定，不在商店售卖 */
  giftOnly?: boolean
}

export const COMPANION_ITEMS: readonly CompanionItemDef[] = [
  // 头饰（帽子 / 发饰）
  { id: 'hat-santa', slot: 'hat', nameKey: 'comp.item.hat_santa', cost: 0, icon: '🎅', image: '/companion/hats/hat-santa.webp', giftOnly: true },
  { id: 'hat-bow', slot: 'hat', nameKey: 'comp.item.hat_bow', cost: 1500, icon: '🎀', image: '/companion/hats/hat-bow.webp' },
  { id: 'hat-star', slot: 'hat', nameKey: 'comp.item.hat_star', cost: 1800, icon: '⭐', image: '/companion/hats/hat-star.webp' },
  { id: 'hat-crown', slot: 'hat', nameKey: 'comp.item.hat_crown', cost: 2000, icon: '👑', image: '/companion/hats/hat-crown.webp' },
  { id: 'hat-wizard', slot: 'hat', nameKey: 'comp.item.hat_wizard', cost: 2500, icon: '🧙', image: '/companion/hats/hat-wizard.webp' },
  // 脸饰（眼镜 / 墨镜 —— 保留 hat-glasses 原 id 以兼容已购买记录与云同步）
  { id: 'face-round', slot: 'face', nameKey: 'comp.item.face_round', cost: 1200, icon: '👓', image: '/companion/accessories/face-round.webp' },
  { id: 'face-heart', slot: 'face', nameKey: 'comp.item.face_heart', cost: 1800, icon: '🩷', image: '/companion/accessories/face-heart.webp' },
  { id: 'hat-glasses', slot: 'face', nameKey: 'comp.item.hat_glasses', cost: 2000, icon: '🕶️', image: '/companion/hats/hat-glasses.webp' },
  // 胸针饰品（戴在胸前）
  { id: 'body-star', slot: 'body', nameKey: 'comp.item.body_star', cost: 1000, icon: '🌟', image: '/companion/accessories/body-star.webp' },
  { id: 'body-heart', slot: 'body', nameKey: 'comp.item.body_heart', cost: 1200, icon: '💖', image: '/companion/accessories/body-heart.webp' },
  { id: 'body-flower', slot: 'body', nameKey: 'comp.item.body_flower', cost: 1400, icon: '🌸', image: '/companion/accessories/body-flower.webp' },
  { id: 'body-bell', slot: 'body', nameKey: 'comp.item.body_bell', cost: 1600, icon: '🔔', image: '/companion/accessories/body-bell.webp' },
  // 光环
  { id: 'aura-stardust', slot: 'aura', nameKey: 'comp.item.aura_stardust', cost: 2500, icon: '✨' },
  { id: 'aura-frost', slot: 'aura', nameKey: 'comp.item.aura_frost', cost: 3000, icon: '❄️' },
  { id: 'aura-rainbow', slot: 'aura', nameKey: 'comp.item.aura_rainbow', cost: 3500, icon: '🌈' },
  { id: 'aura-flame', slot: 'aura', nameKey: 'comp.item.aura_flame', cost: 4000, icon: '🔥' },
  // 小屋主题
  { id: 'room-candy', slot: 'room', nameKey: 'comp.item.room_candy', cost: 0, icon: '🍬', image: '/companion/rooms/room-candy.webp', freeDefault: true },
  { id: 'room-starlight', slot: 'room', nameKey: 'comp.item.room_starlight', cost: 3000, icon: '🌌', image: '/companion/rooms/room-starlight.webp' },
  { id: 'room-treehouse', slot: 'room', nameKey: 'comp.item.room_treehouse', cost: 3500, icon: '🌳', image: '/companion/rooms/room-treehouse.webp' },
  { id: 'room-coral', slot: 'room', nameKey: 'comp.item.room_coral', cost: 3500, icon: '🪸', image: '/companion/rooms/room-coral.webp' },
  { id: 'room-christmas', slot: 'room', nameKey: 'comp.item.room_christmas', cost: 4000, icon: '🎄', image: '/companion/rooms/room-christmas.webp' },
]

export function getCompanionItem(id: string): CompanionItemDef | undefined {
  return COMPANION_ITEMS.find((x) => x.id === id)
}

export interface CompanionEquip {
  hat?: string
  face?: string
  body?: string
  aura?: string
  room: string
}

export const DEFAULT_EQUIP: CompanionEquip = { room: 'room-candy' }
