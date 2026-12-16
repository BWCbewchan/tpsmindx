import type { SalaryAdjustment } from '@/lib/check-cong-service'

export function SalaryAdjustments({ items, reveal = true }: { items?: SalaryAdjustment[]; reveal?: boolean }) {
  if (!items?.length) return null
  return <div className="mt-2 space-y-1.5 text-xs">
    {items.map((item) => <div key={`${item.type}-${item.requestId}`} className={`rounded-lg border px-2.5 py-2 ${item.type === 'bonus' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
      <p className="font-semibold">
        {item.type === 'bonus' ? 'Bonus' : 'Hạ lương'}
        {reveal && item.amount != null ? ` · ${item.amount > 0 ? '+' : ''}${item.amount.toLocaleString('vi-VN')}đ` : ''}
        {item.requestId > 0 ? ` · Phiếu #${item.requestId}` : ' · Mẫu xem trước'}
      </p>
      {reveal && <p className="mt-0.5 whitespace-normal font-normal leading-relaxed">{item.description}</p>}
    </div>)}
  </div>
}
