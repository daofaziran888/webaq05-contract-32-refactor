<template>
  <section class="page circulation">
    <div class="page-head"><h2>合同材料流转</h2></div>
    <section class="desk-panel" aria-labelledby="intake-title">
      <h3 id="intake-title">收件登记</h3>
      <div class="desk-actions">
        <button class="btn" type="button" @click="input = JSON.stringify(samplePacket, null, 2)">填入示例材料</button>
        <label>从文件选择 <input type="file" accept="application/json,.json" @change="chooseFile" /></label>
      </div>
      <label class="desk-field">材料 JSON
        <textarea v-model="input" rows="5" spellcheck="false" />
      </label>
      <button class="btn primary" type="button" @click="receive">登记材料</button>
    </section>

    <p v-if="message" class="desk-feedback" role="status">{{ message }}</p>
    <section class="desk-panel" aria-labelledby="review-title">
      <h3 id="review-title">审阅记录</h3>
      <label v-if="docket.reviews.length" class="desk-field">合同与版本
        <select v-model="reviewKey" @change="reason = ''">
          <option value="">请选择材料</option>
          <option v-for="review in docket.reviews" :key="packetKey(review.packet)" :value="packetKey(review.packet)">
            {{ packetKey(review.packet) }} · {{ review.state }}
          </option>
        </select>
      </label>
      <p v-else>还没有登记的材料。</p>
      <template v-if="current">
        <p>交付对象 {{ current.packet.counterparty }}</p>
        <div class="desk-columns">
          <section aria-label="经办原件">
            <h4>经办原件</h4>
            <ContractSections :sections="current.packet.sections" show-scope />
          </section>
          <section aria-label="交付预览">
            <h4>交付预览</h4>
            <ContractSections v-if="visibleSections.length" :sections="visibleSections" />
            <p v-else>没有可交付正文。</p>
          </section>
        </div>
        <template v-if="current.state === '待审阅'">
          <button class="btn primary" type="button" @click="issueCurrent">签发给交付对象</button>
          <label class="desk-field">退回原因 <input v-model="reason" maxlength="1000" /></label>
          <button class="btn" type="button" @click="returnCurrent">退回材料</button>
        </template>
        <p v-else-if="current.reason">退回原因 {{ current.reason }}</p>
      </template>
    </section>

    <section class="desk-panel" aria-labelledby="delivery-title">
      <h3 id="delivery-title">签发和归档</h3>
      <RouterLink to="/delivery-reader">打开交付件查验页</RouterLink>
      <label v-if="docket.deliveries.length" class="desk-field">签发编号
        <select v-model="deliveryKey">
          <option value="">请选择签发件</option>
          <option v-for="item in docket.deliveries" :key="item.copy.reference" :value="item.copy.reference">
            {{ item.copy.reference }} · {{ item.copy.counterparty }}
          </option>
        </select>
      </label>
      <p v-else>还没有签发件。</p>
      <article v-if="delivery" aria-label="交付件">
        <p>{{ delivery.copy.reference }} · {{ delivery.copy.counterparty }}</p>
        <ContractSections :sections="delivery.copy.sections" />
        <p v-if="delivery.acknowledgedAt">
          已登记收件回执<span v-if="delivery.receipt">（文件已核对，实收时间 {{ delivery.receipt.acknowledgedAt }}）</span>
        </p>
        <p v-if="delivery.archivedAt">已归档</p>
        <div class="desk-actions">
          <button class="btn" type="button" @click="downloadCopy(delivery.copy)">下载交付件</button>
          <button class="btn" type="button" :disabled="!!delivery.acknowledgedAt" @click="markReceived">手工登记收件回执</button>
          <label>核对收件回执文件 <input type="file" accept="application/json,.json" @change="checkReceiptFile" /></label>
          <button class="btn" type="button" :disabled="!delivery.acknowledgedAt || !!delivery.archivedAt" @click="markArchived">归档交付件</button>
        </div>
      </article>
    </section>
    <section class="desk-panel" aria-labelledby="archive-detail-title">
      <h3 id="archive-detail-title">归档详情</h3>
      <label v-if="archivedDeliveries.length" class="desk-field">归档交付件
        <select v-model="archiveKey">
          <option value="">请选择归档交付件</option>
          <option v-for="item in archivedDeliveries" :key="item.copy.reference" :value="item.copy.reference">
            {{ item.copy.reference }} · {{ item.copy.counterparty }}
          </option>
        </select>
      </label>
      <p v-else>还没有已归档的交付件。</p>
      <article v-if="archivedDelivery" aria-label="归档详情">
        <p>{{ archivedDelivery.copy.reference }} · 归档时间 {{ archivedDelivery.archivedAt }}</p>
        <p v-if="archivedDelivery.receipt">
          首次领取（实收）时间 {{ archivedDelivery.receipt.acknowledgedAt }} · 回执摘要 {{ archivedDelivery.receipt.copyDigest.slice(0, 16) }}…
        </p>
        <p v-else>该档案未留存实际收件凭据，无法独立核对。</p>
        <ContractSections :sections="archivedDelivery.copy.sections" />
        <label>核对留存的收件凭据 <input type="file" accept="application/json,.json" :disabled="!archivedDelivery.receipt" @change="checkArchivedReceipt" /></label>
      </article>
    </section>
    <section class="desk-panel" aria-labelledby="dispatch-title">
      <h3 id="dispatch-title">交接批次</h3>
      <form v-if="docket.deliveries.length" @submit.prevent="createDispatch">
        <label class="desk-field">交接批号 <input v-model="dispatchId" required maxlength="48" /></label>
        <fieldset>
          <legend>选入签发件</legend>
          <div v-for="item in docket.deliveries" :key="item.copy.reference">
            <label><input v-model="dispatchReferences" type="checkbox" :value="item.copy.reference" /> {{ item.copy.reference }} · {{ item.copy.counterparty }}</label>
          </div>
        </fieldset>
        <button class="btn" type="submit">登记交接批次</button>
      </form>
      <p v-else>签发后可将多份材料整理为一个交接包。</p>
      <ul class="reply-list">
        <li v-for="board in dispatchBoards" :key="board.dispatch.id">
          <p>
            {{ board.dispatch.id }} · {{ board.dispatch.recipient }} · {{ board.claims.length }} 份
            · {{ board.closed ? '已结案' : '待补齐' }}
            <button class="btn" type="button" @click="exportDispatch(board.dispatch.id)">下载交接包</button>
          </p>
          <ul>
            <li v-for="claim in board.claims" :key="claim.reference">
              {{ claim.reference }} · {{ claim.receipt ? `实收 ${claim.receipt.acknowledgedAt}` : '待领取' }}
            </li>
          </ul>
          <div v-if="appendable(board.dispatch).length" class="desk-actions">
            <label>补入签发件
              <select v-model="appendChoices[board.dispatch.id]">
                <option value="">请选择签发件</option>
                <option v-for="copy in appendable(board.dispatch)" :key="copy.reference" :value="copy.reference">
                  {{ copy.reference }}
                </option>
              </select>
            </label>
            <button class="btn" type="button" :disabled="!appendChoices[board.dispatch.id]" @click="appendDispatch(board.dispatch.id)">补入交接包</button>
          </div>
        </li>
      </ul>
      <div v-if="docket.dispatches.length" class="desk-actions">
        <label>交接包回执核对
          <select v-model="dispatchCheckId">
            <option value="">请选择交接批次</option>
            <option v-for="item in docket.dispatches" :key="item.id" :value="item.id">{{ item.id }}</option>
          </select>
        </label>
        <label>收件回执文件 <input type="file" accept="application/json,.json" :disabled="!dispatchCheckId" @change="checkDispatchReceipt" /></label>
      </div>
    </section>
    <section v-if="delivery" class="desk-panel" aria-labelledby="reply-title">
      <h3 id="reply-title">办理修订回传</h3>
      <label>选择修订回传文件 <input type="file" accept="application/json,.json" @change="readReplyFile" /></label>
      <p v-if="!replies.length">此签发件没有登记回传。</p>
      <ul v-else class="reply-list">
        <li v-for="reply in replies" :key="JSON.stringify(reply.edit)">
          <p>{{ reply.edit.sectionId }} · {{ reply.edit.replacement }}</p>
          <button v-if="reply.nextReference" class="btn" type="button" @click="reviewKey = reply.nextReference || ''">打开后续材料</button>
          <form v-else @submit.prevent="revise(reply.edit, $event)">
            <label>后续版本 <input name="version" required maxlength="48" /></label>
            <button class="btn" type="submit">创建后续材料</button>
          </form>
        </li>
      </ul>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { listRows } from '@/data/local-store'
import ContractSections from '@/components/ContractSections.vue'
import {
  acknowledge, appendToDispatch, archiveCopy, counterpartySections, createRevisedPacket, dispatchClaims, dispatchFile,
  downloadCopy, downloadDispatch, issue, loadDocket, packetKey, readPacket, recordReceipt, register, registerDispatch,
  returnForChange, samplePacket, saveReturnedEdit, updateDocket, verifyArchivedReceipt, verifyDispatchReceipt, verifyReceipt,
  verifyReturnedEdit,
} from '@/domain/material-circulation'
import type { Copy, Dispatch, Docket, ReturnedEdit } from '@/domain/material-circulation'

const docket = ref<Docket>({ reviews: [], deliveries: [], replies: [], dispatches: [] })
const route = useRoute()
const input = ref('')
const message = ref('')
const reason = ref('')
const reviewKey = ref('')
const deliveryKey = ref('')
const archiveKey = ref('')
const dispatchId = ref('')
const dispatchCheckId = ref('')
const dispatchReferences = ref<string[]>([])
const appendChoices = reactive<Record<string, string>>({})
const current = computed(() => docket.value.reviews.find(review => packetKey(review.packet) === reviewKey.value))
const visibleSections = computed(() => current.value ? counterpartySections(current.value.packet) : [])
const delivery = computed(() => docket.value.deliveries.find(item => item.copy.reference === deliveryKey.value))
const archivedDeliveries = computed(() => docket.value.deliveries.filter(item => item.archivedAt))
const archivedDelivery = computed(() => archivedDeliveries.value.find(item => item.copy.reference === archiveKey.value))
const dispatchBoards = computed(() => docket.value.dispatches.map(dispatch => dispatchClaims(docket.value, dispatch.id)))

const replies = computed(() => docket.value.replies.filter(item => item.edit.reference === deliveryKey.value))

function refresh() {
  try {
    docket.value = loadDocket(localStorage)
  } catch {
    message.value = '本地材料记录无法读取，请保留原记录以备核查。'
  }
}

function prepareSource() {
  const contract = route.query.contract
  if (typeof contract !== 'string' || !contract) return
  const rows = listRows('clause').filter(row => row['文档编号'] === contract && row.status === '已核准')
  if (!rows.length) {
    message.value = '这份合同没有已核准条款。'
    return
  }
  input.value = JSON.stringify({
    documentId: contract,
    revision: '',
    counterparty: '',
    sections: rows.map(row => ({
      id: `clause-${row.id}`,
      text: String(row['条款正文'] ?? ''),
      format: '正文',
      scope: '仅供经办',
    })),
  }, null, 2)
  message.value = '已载入核准条款。请确认版本、交付对象及每段的阅览范围。'
}

onMounted(() => {
  refresh()
  prepareSource()
  window.addEventListener('storage', refresh)
})
onUnmounted(() => window.removeEventListener('storage', refresh))

async function chooseFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  try {
    if (file.size > 256 * 1024) throw new Error('材料超过 256 KiB')
    input.value = await file.text()
    message.value = '文件已载入，确认内容后登记。'
  } catch (error) {
    message.value = error instanceof Error ? error.message : '文件无法读取'
  } finally {
    target.value = ''
  }
}

function change(action: (current: Docket) => void, feedback: string): boolean {
  try {
    docket.value = updateDocket(localStorage, action)
    message.value = feedback
    return true
  } catch (error) {
    message.value = error instanceof Error ? error.message : '材料无法办理'
    return false
  }
}

function receive() {
  let key = ''
  if (change(data => {
    const packet = readPacket(input.value)
    register(data, packet)
    key = packetKey(packet)
  }, '材料已登记。')) {
    reviewKey.value = key
    reason.value = ''
    input.value = ''
  }
}

function issueCurrent() {
  if (change(data => issue(data, reviewKey.value, new Date().toISOString()), '交付件已签发。')) {
    deliveryKey.value = reviewKey.value
  }
}

function returnCurrent() {
  if (change(data => returnForChange(data, reviewKey.value, reason.value), '材料已退回。')) reason.value = ''
}

async function checkReceiptFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  const copy = delivery.value?.copy
  if (!copy || !file) return
  try {
    if (file.size > 8192) throw new Error('收件回执文件超过 8 KiB')
    const receipt = await verifyReceipt(await file.text(), copy)
    if (deliveryKey.value !== copy.reference) throw new Error('选中的签发件已改变，请重新选择回执文件')
    change(data => recordReceipt(data, receipt), '收件回执文件已核对。')
  } catch (error) {
    message.value = error instanceof Error ? error.message : '收件回执无法核对'
  } finally {
    target.value = ''
  }
}

async function readReplyFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  const copy = delivery.value?.copy
  if (!copy || !file) return
  try {
    if (file.size > 16 * 1024) throw new Error('修订回传文件超过 16 KiB')
    const edit = await verifyReturnedEdit(await file.text(), copy)
    if (deliveryKey.value !== copy.reference) throw new Error('签发件已切换，请重新选择回传文件')
    change(data => saveReturnedEdit(data, edit), '修订回传已登记。')
  } catch (error) {
    message.value = error instanceof Error ? error.message : '修订回传无法办理'
  } finally {
    target.value = ''
  }
}

function revise(edit: ReturnedEdit, event: Event) {
  const form = event.target as HTMLFormElement
  const version = String(new FormData(form).get('version') ?? '')
  let next = ''
  if (change(data => { next = createRevisedPacket(data, edit, version) }, '后续材料已登记，等待审阅。')) {
    reviewKey.value = next
    reason.value = ''
  }
}

function createDispatch() {
  if (change(data => registerDispatch(data, dispatchId.value, dispatchReferences.value, new Date().toISOString()), '交接批次已登记。')) {
    dispatchId.value = ''
    dispatchReferences.value = []
  }
}

function exportDispatch(id: string) {
  try {
    downloadDispatch(loadDocket(localStorage), id)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '交接包无法下载'
  }
}

function appendable(dispatch: Dispatch): Copy[] {
  return docket.value.deliveries
    .map(item => item.copy)
    .filter(copy => copy.counterparty === dispatch.recipient && !dispatch.references.includes(copy.reference))
}

function appendDispatch(id: string) {
  const reference = appendChoices[id]
  if (!reference) return
  if (change(data => appendToDispatch(data, id, [reference]), '签发件已补入交接包。')) {
    appendChoices[id] = ''
  }
}

async function checkDispatchReceipt(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  const id = dispatchCheckId.value
  if (!file || !id) return
  try {
    if (file.size > 8192) throw new Error('收件回执文件超过 8 KiB')
    const receipt = await verifyDispatchReceipt(await file.text(), dispatchFile(loadDocket(localStorage), id))
    change(data => recordReceipt(data, receipt), `交接包回执已核对：${receipt.reference} 实收 ${receipt.acknowledgedAt}。`)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '交接包回执无法核对'
  } finally {
    target.value = ''
  }
}

async function checkArchivedReceipt(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  try {
    if (file.size > 8192) throw new Error('收件回执文件超过 8 KiB')
    const receipt = await verifyArchivedReceipt(loadDocket(localStorage), await file.text())
    if (receipt.reference !== archiveKey.value) throw new Error('该回执对应另一份签发件，请切换选择')
    message.value = `归档凭据核对一致：首次领取（实收）时间 ${receipt.acknowledgedAt}。`
  } catch (error) {
    message.value = error instanceof Error ? error.message : '收件凭据无法核对'
  } finally {
    target.value = ''
  }
}

function markReceived() {
  change(data => acknowledge(data, deliveryKey.value, new Date().toISOString()), '收件回执已登记。')
}

function markArchived() {
  change(data => archiveCopy(data, deliveryKey.value, new Date().toISOString()), '交付件已归档。')
}
</script>

<style scoped>
.circulation { max-width: 72rem; }
.desk-panel { margin-block: 1rem; padding: 1rem; border: 1px solid #d7dee8; border-radius: .5rem; background: white; }
.desk-panel h3 { margin: 0 0 .8rem; }
.desk-actions { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; }
.desk-field { display: grid; gap: .35rem; margin-block: .75rem; max-width: 44rem; }
.desk-field textarea, .desk-field input, .desk-field select { font: inherit; padding: .5rem; border: 1px solid #aab5c3; border-radius: .3rem; width: 100%; }
.desk-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 1rem; margin-block: .75rem; }
.desk-columns section { padding: .7rem; background: #f6f8fa; border-radius: .3rem; }
.desk-columns h4 { margin: 0; }
.desk-feedback { padding: .7rem; background: #eef4fc; }
.reply-list { padding-inline-start: 1.5rem; }
</style>
