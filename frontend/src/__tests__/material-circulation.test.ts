/**
 * 合同材料流转 —— 收件凭据三入口核对验收
 *
 * 场景：同一合同的两次真实交付（早档 R1、晚件 R2 标点更正）。
 *   1. 早档回执验真后归档，收件同事持有按原实收时间出具的旧证明。
 *   2. 同一份旧证明在交付件、交接包、档案三个入口的核对结果一致。
 *   3. 两个账号同时重交同一张旧回执：幂等，实收时间不变；旧证明只出具一次，
 *      时间不同的新回执不能顶替。
 *   4. 晚件预览不能用于领取，也不能冒充早档；整批在晚件补齐并实际领取后才结案。
 *   5. 回归：同编号不同内容的来件不能通过；交付件与归档预览不带仅供经办附注。
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  acknowledge,
  appendToDispatch,
  archiveCopy,
  dispatchClaims,
  dispatchFile,
  issue,
  loadDocket,
  makeReceipt,
  readCopy,
  readDispatchFile,
  readPacket,
  recordReceipt,
  register,
  registerDispatch,
  updateDocket,
  verifyArchivedReceipt,
  verifyDispatchReceipt,
  verifyReceipt,
} from '@/domain/material-circulation'
import type { Copy, Docket, Receipt } from '@/domain/material-circulation'

const storageKey = 'contract-review-desk:circulation:v1'

const T_ISSUE_EARLY = '2026-12-01T09:00:00.000Z'
const T_RECEIPT_EARLY = '2026-12-02T10:00:00.000Z'
const T_ARCHIVE_EARLY = '2026-12-03T11:00:00.000Z'
const T_DISPATCH = '2026-12-04T09:00:00.000Z'
const T_ISSUE_LATE = '2026-12-05T09:00:00.000Z'
const T_RECEIPT_LATE = '2026-12-06T10:00:00.000Z'

const earlyPacketJson = JSON.stringify({
  documentId: 'HT-502',
  revision: 'R1',
  counterparty: '北岭设备合作方',
  sections: [
    { id: 'delivery', text: '验收件周五 16 时交接。', format: '重点', scope: '对方可阅' },
    { id: 'legal-note', text: '经办律师另行确认备用验收人', format: '强调', scope: '仅供经办' },
  ],
})

// 晚件：同一合同，正文有一处标点更正
const latePacketJson = JSON.stringify({
  documentId: 'HT-502',
  revision: 'R2',
  counterparty: '北岭设备合作方',
  sections: [
    { id: 'delivery', text: '验收件周五 16 时交接，', format: '重点', scope: '对方可阅' },
    { id: 'legal-note', text: '经办律师另行确认备用验收人', format: '强调', scope: '仅供经办' },
  ],
})

function emptyDocket(): Docket {
  return { reviews: [], deliveries: [], replies: [], dispatches: [] }
}

describe('同一合同两次交付的收件凭据核对', () => {
  let docket: Docket
  let earlyCopy: Copy
  let oldReceipt: Receipt
  let oldReceiptJson: string

  beforeEach(async () => {
    vi.useFakeTimers()
    localStorage.removeItem(storageKey)
    docket = emptyDocket()
    // 早件登记并签发
    register(docket, readPacket(earlyPacketJson))
    vi.setSystemTime(T_ISSUE_EARLY)
    issue(docket, 'HT-502/R1', T_ISSUE_EARLY)
    earlyCopy = docket.deliveries[0].copy
    // 收件同事领取按原实收时间出具的旧证明
    vi.setSystemTime(T_RECEIPT_EARLY)
    oldReceipt = await makeReceipt(earlyCopy)
    oldReceiptJson = JSON.stringify(oldReceipt, null, 2)
    // 经办核对旧证明并登记，随后归档
    recordReceipt(docket, await verifyReceipt(oldReceiptJson, earlyCopy))
    vi.setSystemTime(T_ARCHIVE_EARLY)
    archiveCopy(docket, 'HT-502/R1', T_ARCHIVE_EARLY)
  })

  afterEach(() => {
    vi.useRealTimers()
    localStorage.removeItem(storageKey)
  })

  it('同一份旧证明在交付件、交接包、档案三个入口核对结果一致', async () => {
    registerDispatch(docket, 'B1', ['HT-502/R1'], T_DISPATCH)
    // 交付件入口
    const viaCopy = await verifyReceipt(oldReceiptJson, earlyCopy)
    // 交接包入口
    const viaDispatch = await verifyDispatchReceipt(oldReceiptJson, dispatchFile(docket, 'B1'))
    // 档案入口
    const viaArchive = await verifyArchivedReceipt(docket, oldReceiptJson)
    expect(viaCopy.acknowledgedAt).toBe(T_RECEIPT_EARLY)
    expect(viaDispatch.acknowledgedAt).toBe(T_RECEIPT_EARLY)
    expect(viaArchive.acknowledgedAt).toBe(T_RECEIPT_EARLY)
    expect(viaCopy.copyDigest).toBe(viaDispatch.copyDigest)
    expect(viaDispatch.copyDigest).toBe(viaArchive.copyDigest)
  })

  it('交接包与归档详情的实领记录保持一致', () => {
    registerDispatch(docket, 'B1', ['HT-502/R1'], T_DISPATCH)
    const board = dispatchClaims(docket, 'B1')
    expect(board.closed).toBe(true)
    expect(board.claims).toHaveLength(1)
    expect(board.claims[0].acknowledgedAt).toBe(T_RECEIPT_EARLY)
    expect(board.claims[0].receipt?.acknowledgedAt).toBe(T_RECEIPT_EARLY)
    // 归档详情读同一份台账：首次领取与原实收时间相同
    expect(docket.deliveries[0].receipt?.acknowledgedAt).toBe(T_RECEIPT_EARLY)
    expect(docket.deliveries[0].acknowledgedAt).toBe(T_RECEIPT_EARLY)
  })

  it('交接窗口中途关闭后重开，留存凭据的核对结果不变', async () => {
    // 确认窗口中途关闭 = 页面状态丢失，台账仍在本地
    updateDocket(localStorage, data => {
      data.reviews = docket.reviews
      data.deliveries = docket.deliveries
      data.replies = docket.replies
      data.dispatches = docket.dispatches
    })
    const reopened = loadDocket(localStorage)
    const again = await verifyArchivedReceipt(reopened, oldReceiptJson)
    expect(again.acknowledgedAt).toBe(T_RECEIPT_EARLY)
    expect(again.copyDigest).toBe(oldReceipt.copyDigest)
  })

  it('两个账号同时重交同一张旧回执：幂等，实收时间不变', () => {
    const before = JSON.stringify(docket)
    recordReceipt(docket, oldReceipt) // 账号一重交
    recordReceipt(docket, oldReceipt) // 账号二重交
    expect(docket.deliveries[0].acknowledgedAt).toBe(T_RECEIPT_EARLY)
    expect(JSON.stringify(docket)).toBe(before)
  })

  it('旧证明只出具一次：时间不同的新回执不能顶替', async () => {
    vi.setSystemTime('2026-12-07T10:00:00.000Z')
    const regenerated = await makeReceipt(earlyCopy)
    const regeneratedJson = JSON.stringify(regenerated)
    expect(regenerated.acknowledgedAt).not.toBe(T_RECEIPT_EARLY)
    // 交付件入口：正文可对上，但登记时与留存回执冲突
    await expect(verifyReceipt(regeneratedJson, earlyCopy)).resolves.toBeTruthy()
    expect(() => recordReceipt(docket, regenerated)).toThrow('该签发件已有收件回执')
    // 档案入口：与留存凭据不一致
    await expect(verifyArchivedReceipt(docket, regeneratedJson)).rejects.toThrow('该回执与档案留存的收件凭据不一致')
  })

  it('晚件预览不能用于领取，晚件回执不能冒充早档', async () => {
    // 晚件此时只是经办预览（审阅记录），不是可领取的交付件
    register(docket, readPacket(latePacketJson))
    expect(() => readCopy(latePacketJson)).toThrow('该文件无法作为交付件查阅')
    // 晚件真正签发后，其回执也不能冒充早档已经领到的材料
    vi.setSystemTime(T_ISSUE_LATE)
    issue(docket, 'HT-502/R2', T_ISSUE_LATE)
    const lateCopy = docket.deliveries[1].copy
    vi.setSystemTime(T_RECEIPT_LATE)
    const lateReceipt = await makeReceipt(lateCopy)
    await expect(verifyReceipt(JSON.stringify(lateReceipt), earlyCopy)).rejects.toThrow('该回执与选中的签发件不匹配')
    await expect(verifyArchivedReceipt(docket, JSON.stringify(lateReceipt))).rejects.toThrow('该签发件尚未归档')
  })

  it('整批在晚件补齐并实际领取之后才结案，已领早档不再交第二次', async () => {
    registerDispatch(docket, 'B1', ['HT-502/R1'], T_DISPATCH)
    expect(dispatchClaims(docket, 'B1').closed).toBe(true)
    // 晚件真正签发后补入同一交班事项
    register(docket, readPacket(latePacketJson))
    vi.setSystemTime(T_ISSUE_LATE)
    issue(docket, 'HT-502/R2', T_ISSUE_LATE)
    appendToDispatch(docket, 'B1', ['HT-502/R2'])
    let board = dispatchClaims(docket, 'B1')
    expect(board.closed).toBe(false)
    expect(board.claims.map(claim => claim.reference)).toEqual(['HT-502/R1', 'HT-502/R2'])
    expect(board.claims[1].receipt).toBeNull()
    // 重复补入已领取的早档：不再交第二次
    appendToDispatch(docket, 'B1', ['HT-502/R1'])
    expect(dispatchClaims(docket, 'B1').claims).toHaveLength(2)
    // 晚件实际收件回执从同一交接包核对并领取
    const lateCopy = docket.deliveries[1].copy
    vi.setSystemTime(T_RECEIPT_LATE)
    const lateReceiptJson = JSON.stringify(await makeReceipt(lateCopy))
    const verified = await verifyDispatchReceipt(lateReceiptJson, dispatchFile(docket, 'B1'))
    expect(verified.acknowledgedAt).toBe(T_RECEIPT_LATE)
    recordReceipt(docket, verified)
    board = dispatchClaims(docket, 'B1')
    expect(board.closed).toBe(true)
    expect(board.claims[1].receipt?.acknowledgedAt).toBe(T_RECEIPT_LATE)
  })

  it('回归：同编号不同内容的来件试核晚档，不能通过', async () => {
    register(docket, readPacket(latePacketJson))
    vi.setSystemTime(T_ISSUE_LATE)
    issue(docket, 'HT-502/R2', T_ISSUE_LATE)
    const lateCopy = docket.deliveries[1].copy
    // 同编号（HT-502/R2）但正文不同的伪造交付件
    const forged: Copy = {
      ...lateCopy,
      sections: [{ id: 'delivery', text: '验收件周五 17 时交接，', format: '重点', scope: '对方可阅' }],
    }
    const forgedReceiptJson = JSON.stringify(await makeReceipt(forged))
    await expect(verifyReceipt(forgedReceiptJson, lateCopy)).rejects.toThrow('该回执与选中的签发件不匹配')
    registerDispatch(docket, 'B2', ['HT-502/R2'], T_DISPATCH)
    await expect(verifyDispatchReceipt(forgedReceiptJson, dispatchFile(docket, 'B2'))).rejects.toThrow('该回执与选中的签发件不匹配')
    // 伪造回执登记不到真账上
    recordReceipt(docket, await verifyReceipt(JSON.stringify(await makeReceipt(lateCopy)), lateCopy))
    await expect(verifyArchivedReceipt(docket, forgedReceiptJson)).rejects.toThrow('该签发件尚未归档')
    expect(docket.deliveries[1].receipt?.copyDigest).not.toBe(JSON.parse(forgedReceiptJson).copyDigest)
  })

  it('回归：交付件与归档预览不带仅供经办的附注', () => {
    expect(earlyCopy.sections.every(section => section.scope === '对方可阅')).toBe(true)
    expect(earlyCopy.sections.map(section => section.id)).toEqual(['delivery'])
    // 夹带仅供经办段落的文件不能作为交付件查阅
    const tainted = JSON.stringify({
      ...earlyCopy,
      sections: [...earlyCopy.sections, { id: 'legal-note', text: '内部附注', format: '强调', scope: '仅供经办' }],
    })
    expect(() => readCopy(tainted)).toThrow('该文件无法作为交付件查阅')
    // 归档详情展示的正是这份过滤后的交付件
    expect(docket.deliveries[0].copy.sections).toEqual(earlyCopy.sections)
  })
})

describe('既有行为回归', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.removeItem(storageKey)
  })

  afterEach(() => {
    vi.useRealTimers()
    localStorage.removeItem(storageKey)
  })

  it('手工登记收件回执后归档的既有路径不变，老档案诚实报告无留存凭据', async () => {
    const docket = emptyDocket()
    register(docket, readPacket(latePacketJson))
    vi.setSystemTime(T_ISSUE_LATE)
    issue(docket, 'HT-502/R2', T_ISSUE_LATE)
    acknowledge(docket, 'HT-502/R2', T_RECEIPT_LATE)
    archiveCopy(docket, 'HT-502/R2', '2026-12-07T09:00:00.000Z')
    const delivery = docket.deliveries[0]
    expect(delivery.acknowledgedAt).toBe(T_RECEIPT_LATE)
    expect(delivery.receipt).toBeUndefined()
    // 老档案没有用于独立核对的实际收件凭据
    const lateReceiptJson = JSON.stringify(await makeReceipt(delivery.copy))
    await expect(verifyArchivedReceipt(docket, lateReceiptJson)).rejects.toThrow('该档案没有留存实际收件凭据，无法独立核对')
    // 已归档且无留存回执：补登被拒（既有行为）
    expect(() => recordReceipt(docket, JSON.parse(lateReceiptJson))).toThrow('该签发件已经归档')
  })

  it('未登记收件回执不能归档', () => {
    const docket = emptyDocket()
    register(docket, readPacket(earlyPacketJson))
    issue(docket, 'HT-502/R1', T_ISSUE_EARLY)
    expect(() => archiveCopy(docket, 'HT-502/R1', T_ARCHIVE_EARLY)).toThrow('请先登记收件回执')
  })

  it('收件时间早于签发时间的回执被拒', async () => {
    const docket = emptyDocket()
    register(docket, readPacket(earlyPacketJson))
    vi.setSystemTime(T_ISSUE_EARLY)
    issue(docket, 'HT-502/R1', T_ISSUE_EARLY)
    const early = docket.deliveries[0].copy
    const receipt = { reference: early.reference, copyDigest: (await makeReceipt(early)).copyDigest, acknowledgedAt: '2026-11-01T00:00:00.000Z' }
    await expect(verifyReceipt(JSON.stringify(receipt), early)).rejects.toThrow('收件时间早于签发时间')
  })

  it('交接批次既有校验不变', () => {
    const docket = emptyDocket()
    register(docket, readPacket(earlyPacketJson))
    issue(docket, 'HT-502/R1', T_ISSUE_EARLY)
    registerDispatch(docket, 'B1', ['HT-502/R1'], T_DISPATCH)
    expect(() => registerDispatch(docket, 'B1', ['HT-502/R1'], T_DISPATCH)).toThrow('交接批号已经存在，请打开原批次')
    // 不同交付对象不能并入同一交接包
    const other = JSON.stringify({
      documentId: 'HT-503', revision: 'R1', counterparty: '南洲采购方',
      sections: [{ id: 'delivery', text: '设备清单一份', format: '正文', scope: '对方可阅' }],
    })
    register(docket, readPacket(other))
    issue(docket, 'HT-503/R1', T_ISSUE_EARLY)
    expect(() => appendToDispatch(docket, 'B1', ['HT-503/R1'])).toThrow('请将不同交付对象分开交接')
    expect(() => appendToDispatch(docket, 'B9', ['HT-502/R1'])).toThrow('交接批次不存在')
    // 交接包文件既有校验
    const file = dispatchFile(docket, 'B1')
    expect(() => readDispatchFile(JSON.stringify({ ...file, copies: [...file.copies, ...file.copies] }))).toThrow('交接包内的签发件重复或交付对象不一致')
  })

  it('回执没有对应签发件时各入口均拒绝', async () => {
    const docket = emptyDocket()
    register(docket, readPacket(earlyPacketJson))
    issue(docket, 'HT-502/R1', T_ISSUE_EARLY)
    const receipt = JSON.stringify(await makeReceipt(docket.deliveries[0].copy))
    expect(() => recordReceipt(docket, { ...JSON.parse(receipt), reference: 'HT-999/R1' })).toThrow('请先选中要办理的签发件')
    await expect(verifyArchivedReceipt(docket, JSON.stringify({ ...JSON.parse(receipt), reference: 'HT-999/R1' }))).rejects.toThrow('该回执没有对应的签发件')
    registerDispatch(docket, 'B1', ['HT-502/R1'], T_DISPATCH)
    await expect(verifyDispatchReceipt(JSON.stringify({ ...JSON.parse(receipt), reference: 'HT-999/R1' }), dispatchFile(docket, 'B1'))).rejects.toThrow('该回执不在这个交接包里')
  })
})
