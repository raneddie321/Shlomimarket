// What happens when a payment changes state.
import { pushStaff, paidMessage } from './push.js'
import { reportSales } from './sales.js'
export async function onPaid(order) {
  await pushStaff(paidMessage(order))
  if (order.paymentStatus === 'paid')
    await reportSales().catch((e) => console.error('sales', e.name))
}
