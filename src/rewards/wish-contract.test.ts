import { describe, it, expect } from 'vitest'
import rewardsPage from './RewardsPage.tsx?raw'

/**
 * 愿望扭蛋不可撤销契约：
 * 孩子抽中普通愿望后如果能在兑换记录点「撤回」退回积分重抽，整套概率与惊喜感就彻底废了。
 * 孩子端只允许对普通兑换（kind === 'reward'）渲染撤销按钮；家长端（RewardConfig）仍可人工取消。
 */
describe('愿望扭蛋机不可撤销契约', () => {
  it('RewardsPage 撤销按钮严格门控 kind === "reward"', () => {
    expect(rewardsPage).toContain("h.status === 'pending' && h.kind === 'reward'")
    expect(rewardsPage).not.toMatch(/h\.status === 'pending'\s*\)\s*&&\s*\(/)
  })
})
