import { describe, expect, it } from 'vitest'
import { targetsAllowViewer, type FamilyTargetViewer } from '../announcement-scope'

const pupilInP3: FamilyTargetViewer = {
  userId: 'pupil-user',
  isParent: false,
  classIds: ['class-p3'],
  sectionIds: ['section-p3a'],
}
const parentOfP3 = { ...pupilInP3, userId: 'parent-user', isParent: true }

describe('targetsAllowViewer', () => {
  it('shows untargeted notices to everyone in the audience', () => {
    expect(targetsAllowViewer([], pupilInP3)).toBe(true)
  })

  it('shows a class notice only to that class and its parents', () => {
    const p3 = [{ targetType: 'class', targetId: 'class-p3' }]
    const p5 = [{ targetType: 'class', targetId: 'class-p5' }]
    expect(targetsAllowViewer(p3, pupilInP3)).toBe(true)
    expect(targetsAllowViewer(p3, parentOfP3)).toBe(true)
    expect(targetsAllowViewer(p5, pupilInP3)).toBe(false)
  })

  it('matches sections, single accounts and all-parents notices', () => {
    expect(targetsAllowViewer([{ targetType: 'section', targetId: 'section-p3a' }], pupilInP3)).toBe(true)
    expect(targetsAllowViewer([{ targetType: 'user', targetId: 'someone-else' }], pupilInP3)).toBe(false)
    expect(targetsAllowViewer([{ targetType: 'user', targetId: 'pupil-user' }], pupilInP3)).toBe(true)
    expect(targetsAllowViewer([{ targetType: 'all_parents', targetId: null }], pupilInP3)).toBe(false)
    expect(targetsAllowViewer([{ targetType: 'all_parents', targetId: null }], parentOfP3)).toBe(true)
  })

  it('never shows staff or department notices to families', () => {
    expect(targetsAllowViewer([{ targetType: 'staff', targetId: null }], parentOfP3)).toBe(false)
    expect(targetsAllowViewer([{ targetType: 'department', targetId: 'd1' }], parentOfP3)).toBe(false)
  })
})
