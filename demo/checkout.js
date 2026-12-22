exports.charge = function charge(order) {
  const discount = order.coupon.percent
  return Math.round(order.cents * (100 - discount) / 100)
}
