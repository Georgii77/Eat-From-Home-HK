import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SeedCatalog } from '../reference/Eat-From-Home-HK-main/backend/ord/catalog.ts';
import { OrderService } from '../reference/Eat-From-Home-HK-main/backend/ord/order-service.ts';
import { DispatchService } from '../reference/Eat-From-Home-HK-main/backend/dlv/dispatch-service.ts';
import { HandoffService } from '../reference/Eat-From-Home-HK-main/backend/dlv/handoff-service.ts';
import { PricingService, computeFare, loadPricingFees } from '../reference/Eat-From-Home-HK-main/backend/prc/pricing-service.ts';

const customer = { email: 'customer@test.invalid', role: 'customer' as const };
const other = { email: 'other@test.invalid', role: 'customer' as const };
const staff = { email: 'staff@test.invalid', role: 'restaurant' as const };
const operator = { email: 'operator@test.invalid', role: 'operator' as const };
const courier = { email: 'courier@test.invalid', role: 'courier' as const };
function setup() {
  const catalog = new SeedCatalog([{id:'r1',name:'Fixture',status:'open',staffEmails:[staff.email],menu:[{id:'m1',name:'Meal',price:12, status:'available'}]}]);
  const orders = new OrderService(catalog);
  const dispatch = new DispatchService([{id:1,email:courier.email,position:{lat:0,lng:0}}],()=>({lat:0,lng:0}));
  const handoffs = new HandoffService(orders,dispatch);
  const pricing = new PricingService(catalog,orders,new Map([[courier.email,1]]));
  handoffs.onDelivered(event=>pricing.recordDelivery(event));
  function ready() {
    const {id} = orders.placeOrder(customer,{restaurantId:'r1',items:[{itemId:'m1',quantity:1}]});
    for (const status of ['accepted','preparing','ready']) orders.changeStatus(staff,id,status);
    dispatch.orderReady({orderId:id,restaurantId:'r1',status:'ready'});
    return id;
  }
  function deliver() {
    dispatch.setDuty(courier,true);
    const id = ready();
    dispatch.acceptOffer(courier,id);
    handoffs.confirmPickup(courier,id);
    handoffs.confirmDelivery(courier,id);
    return id;
  }
  return {orders,dispatch,handoffs,pricing,ready,deliver};
}
test('P5-01: configured fare and exact threshold boundary',()=>{
  const f=loadPricingFees();
  assert.deepEqual(f,{deliveryFee:4.99,serviceFee:1.5,smallOrderThreshold:20,smallOrderSurcharge:2});
  const line=(price:number)=>[{itemId:'m',name:'Meal',price,quantity:1}];
  assert.equal(computeFare(line(12),f).total,20.49);
  assert.equal(computeFare(line(20),f).total,26.49);
  assert.equal(computeFare(line(19.99),f).total,28.48);
  assert.deepEqual(computeFare(line(12),f),computeFare(line(12),f));
});
test('P5-02: offer keeps idle; acceptance binds; handoffs generate summary/charge',()=>{
  const s=setup();s.dispatch.setDuty(courier,true);const id=s.ready();
  assert.equal(s.dispatch.getCourier(courier).state,'idle');
  assert.equal(s.dispatch.getCourier(courier).offer?.orderId,id);
  s.dispatch.acceptOffer(courier,id);
  assert.throws(()=>s.handoffs.confirmDelivery(courier,id));
  s.handoffs.confirmPickup(courier,id);s.handoffs.confirmDelivery(courier,id);
  const summary=s.pricing.getSummary(customer,id);
  assert.equal(summary.fare.total,20.49);
  assert.equal(summary.deliveryEventId,s.orders.getOrder(operator,id).lastEventId);
  assert.equal(s.pricing.listLedger(operator)[0].amount,20.49);
  assert.equal(s.dispatch.getCourier(courier).state,'idle');
});
test('P5-03: role-scoped summary/history and duplicate delivery refusal',()=>{
  const s=setup();const id=s.deliver();
  for(const actor of [customer,staff,courier,operator]) assert.equal(s.pricing.listHistory(actor).length,1);
  assert.deepEqual(s.pricing.listHistory(other),[]);
  assert.throws(()=>s.pricing.getSummary(other,id));
  const summary=s.pricing.getSummary(customer,id);
  assert.throws(()=>s.pricing.recordDelivery({orderId:id,restaurantId:'r1',customerEmail:customer.email,courierId:1,items:summary.items,deliveredAt:summary.deliveredAt,eventId:summary.deliveryEventId}));
  assert.equal(s.pricing.listLedger(operator).length,1);
});
test('P5-04: operator refund appends positive typed entry, original charge remains',()=>{
  const s=setup();const id=s.deliver();
  assert.throws(()=>s.pricing.refund(customer,id));
  s.pricing.refund(operator,id);
  assert.equal(s.orders.getOrder(operator,id).status,'refunded');
  assert.deepEqual(s.pricing.listLedger(operator).map(e=>[e.type,e.amount,e.status]),[['charge',20.49,'delivered'],['refund',20.49,'refunded']]);
  assert.throws(()=>s.pricing.refund(operator,id));
});
test('P5-05: no courier queues; duty-on retries automatically',()=>{
  const s=setup();const id=s.ready();
  assert.equal(s.dispatch.listQueuedOrders(operator)[0].orderId,id);
  s.dispatch.setDuty(courier,true);
  assert.equal(s.dispatch.getCourier(courier).offer?.orderId,id);
});
test('P5-06 FINDING: unrelated customer can read full ledger in current source',()=>{
  const s=setup();s.deliver();
  // Characterization of a defect, not an assertion that this is permitted behavior.
  assert.equal(s.pricing.listLedger(other).length,1);
});
test('P5-07 FINDING: cancelled order has no PRC history or ledger record',()=>{
  const s=setup();const {id}=s.orders.placeOrder(customer,{itemName:'Meal'});
  s.orders.changeStatus(customer,id,'cancelled');
  assert.equal(s.pricing.listHistory(operator).length,0);
  assert.equal(s.pricing.listLedger(operator).length,0);
});
