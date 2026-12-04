import { describe, it, expect } from 'vitest'
import { levelFromXp, xpProgress, isCrownedXp, levelVisuals, MAX_LEVEL, MAX_XP } from './companion-math'
import { COMPANION_ITEMS, COMPANION_PETS, DEFAULT_PET_ID, getCompanionPet } from './companion-defs'
import { pickPetBubbleKey } from './TrainingCompanionBuddy'

const petFiles = Object.keys(import.meta.glob('../../public/companion/pets/*.webp'))
const companionWebpFiles = Object.keys(import.meta.glob('../../public/companion/**/*.webp'))

describe('companion-math', () => {
  it('等级曲线从 Lv.1 升至 Lv.10 皇冠满级', () => {
    expect(levelFromXp(0)).toBe(1)
    expect(levelFromXp(39)).toBe(1)
    expect(levelFromXp(40)).toBe(2)
    expect(levelFromXp(300)).toBe(6)
    expect(levelFromXp(MAX_XP)).toBe(MAX_LEVEL)
    expect(levelFromXp(MAX_XP + 500)).toBe(MAX_LEVEL)
    expect(isCrownedXp(599)).toBe(false)
    expect(isCrownedXp(MAX_XP)).toBe(true)
  })

  it('xpProgress 计算当前级内进度百分比', () => {
    const p1 = xpProgress(20)
    expect(p1.level).toBe(1)
    expect(p1.pct).toBe(50)
    expect(p1.crowned).toBe(false)

    const pMax = xpProgress(MAX_XP)
    expect(pMax.level).toBe(10)
    expect(pMax.pct).toBe(100)
    expect(pMax.crowned).toBe(true)
  })
})

describe('COMPANION_ITEMS', () => {
  it('全部物品 id 唯一且不含冒号、5 类槽位均有道具、贴图文件均存在', () => {
    const ids = COMPANION_ITEMS.map((x) => x.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).not.toContain(':')
    const slots = new Set(COMPANION_ITEMS.map((x) => x.slot))
    expect(slots).toEqual(new Set(['hat', 'face', 'body', 'aura', 'room']))
    for (const item of COMPANION_ITEMS) {
      if (item.image) {
        expect(companionWebpFiles).toContain(`../../public${item.image}`)
      }
    }
  })
})

describe('COMPANION_PETS', () => {
  it('共 9 只专属搭档（覆盖 crown-8）、id 唯一无冒号、且磁盘 WebP 立绘均存在', () => {
    expect(COMPANION_PETS).toHaveLength(9)
    expect(getCompanionPet(DEFAULT_PET_ID)?.id).toBe(DEFAULT_PET_ID)
    const ids = COMPANION_PETS.map((p) => p.id)
    expect(new Set(ids).size).toBe(9)
    for (const pet of COMPANION_PETS) {
      expect(pet.id).not.toContain(':')
      expect(pet.image).toMatch(/^\/companion\/pets\/pet-[a-z]+\.webp$/)
      expect(petFiles).toContain(`../../public${pet.image}`)
    }
  })
})

describe('pickPetBubbleKey', () => {
  it('idle 返回 null，答对/连击/答错按序列轮换鼓励短句 key，Lv.7+ 解锁亲密短句', () => {
    expect(pickPetBubbleKey('idle', 0)).toBeNull()
    expect(pickPetBubbleKey('correct', 0)).toBe('train.pet.good1')
    expect(pickPetBubbleKey('correct', 1)).toBe('train.pet.good2')
    expect(pickPetBubbleKey('combo', 1)).toBe('train.pet.combo2')
    expect(pickPetBubbleKey('wrong', 2)).toBe('train.pet.oops3')
    expect(pickPetBubbleKey('correct', 3, 7)).toBe('train.pet.bond1')
    expect(pickPetBubbleKey('combo', 3, 10)).toBe('train.pet.bond2')
  })
})

describe('levelVisuals — 每一级成长差异 + Lv.5 / Lv.10 大阶段进化', () => {
  it('Lv.1..10 相邻等级视觉特征均有区别，并在 Lv.5 展开星翼、Lv.10 满级进化极光圣翼与星辰光轮', () => {
    const all = Array.from({ length: MAX_LEVEL }, (_, i) => levelVisuals(i + 1))
    // 任意相邻两级不得完全相同
    for (let i = 0; i < all.length - 1; i++) {
      const a = { ...all[i], level: 0 }
      const b = { ...all[i + 1], level: 0 }
      expect(b).not.toEqual(a)
    }
    expect(all[0]).toMatchObject({ stage: 1, wingTier: 0, celestialHalo: false })
    expect(all[4]).toMatchObject({ stage: 2, bodyScale: 1, wingTier: 1, celestialHalo: false })
    expect(all[9]).toMatchObject({ stage: 3, bodyScale: 1, wingTier: 2, celestialHalo: true })
    // 越界钳位
    expect(levelVisuals(0).level).toBe(1)
    expect(levelVisuals(99).level).toBe(MAX_LEVEL)
  })

  it('Lv.5 / Lv.10 进化图层 WebP 文件均存在', () => {
    for (const rel of ['evo-wings-s2.webp', 'evo-wings-s3.webp', 'evo-halo-s3.webp']) {
      expect(companionWebpFiles).toContain(`../../public/companion/evo/${rel}`)
    }
  })
})
