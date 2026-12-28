import type { AIQuote } from '@/types/ai';
import styles from './PricingBreakdown.module.css';
import { formatMicros } from '@/utils/money';
import type { AIAnalysisRecord } from '@/types/domain';

export function PricingBreakdown({ quote, actual = null, markupBps = quote.markupBps }: { quote: AIQuote; actual?: AIAnalysisRecord['billing'] | null; markupBps?: number }) {
  const period = quote.pricingPeriod === 'peak' ? '峰时保守口径' : '非峰时口径';
  return (
    <div className={styles.pricing} aria-label="费用明细">
      <div className={styles.group}>
        <div className={styles.row}><span>厂商 / 模型</span><span className={styles.value}>{quote.provider} · {quote.displayName ?? quote.model}<br /><span className={styles.note}>{quote.modelVersion} · {period}</span></span></div>
        <div className={styles.row}><span>输入类型</span><span className={styles.value}>{quote.inputTypes.join('、')}</span></div>
        <div className={styles.row}><span>预计输入 Token</span><span className={`${styles.value} ${styles.money}`}>{quote.estimatedInputTokens.toLocaleString()}（硬上限 {quote.maxInputTokens.toLocaleString()}）</span></div>
        <div className={styles.row}><span>输出 Token 上限</span><span className={`${styles.value} ${styles.money}`}>{quote.maxOutputTokens.toLocaleString()}</span></div>
      </div>
      <div className={styles.group} aria-label="官方单价">
        <div className={styles.row}><span>缓存命中输入 / 百万 Token</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(quote.rates.cacheHitMicrosPerMillion)}</span></div>
        <div className={styles.row}><span>缓存未命中输入 / 百万 Token</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(quote.rates.cacheMissMicrosPerMillion)}</span></div>
        <div className={styles.row}><span>输出 / 百万 Token</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(quote.rates.outputMicrosPerMillion)}</span></div>
      </div>
      {!actual && <div className={styles.group}>
        <div className={styles.row}><span>预计官方 API 成本</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(quote.estimatedApiCostMicros)}</span></div>
        <div className={styles.row}><span>运营加价（{quote.markupBps / 100}%）</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(quote.estimatedPlatformFeeMicros)}</span></div>
        <div className={`${styles.row} ${styles.total}`}><span>预计总额</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(quote.estimatedTotalMicros)}</span></div>
        <div className={`${styles.row} ${styles.max}`}><span>最高预算（预授权）</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(quote.maxBudgetMicros)}</span></div>
      </div>}
      {actual && <div className={styles.group}>
        <div className={styles.row}><span><span className={styles.actualTag}>实际账单</span>输入 Token（命中缓存）</span><span className={`${styles.value} ${styles.money}`}>{actual.promptTokens.toLocaleString()}（{actual.cachedInputTokens.toLocaleString()}）</span></div>
        <div className={styles.row}><span>输出 Token</span><span className={`${styles.value} ${styles.money}`}>{actual.completionTokens.toLocaleString()}</span></div>
        <div className={styles.row}><span>官方 API 成本</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(actual.apiCostMicros)}</span></div>
        <div className={styles.row}><span>运营加价（{markupBps / 100}%）</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(actual.platformFeeMicros)}</span></div>
        <div className={`${styles.row} ${styles.total}`}><span>实际合计</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(actual.totalMicros)}</span></div>
        <div className={styles.row}><span>预授权最高预算</span><span className={`${styles.value} ${styles.money}`}>{formatMicros(quote.maxBudgetMicros)}</span></div>
      </div>}
      <div className={styles.formula}>费用 = 官方实际 API 成本 × 1.20。{quote.markupBps / 100}% 是运营加价，不是毛利率，也不是已验证的服务器/支付成本。金额为整数微美元；实际结算按供应商返回的 Token 用量和报价时锁定的单价。</div>
      <div className={styles.note}>价格来源：<a href={quote.pricingSource} target="_blank" rel="noopener noreferrer">{quote.pricingSource}</a><br />价格更新时间：{quote.pricingUpdatedAt}。{quote.simulated ? '当前为模拟计费测试：不调用厂商、不产生真实扣款，结果来自测试夹具。' : '正式收费需要法律主体、支付/税务与退款流程审核。'}</div>
    </div>
  );
}
