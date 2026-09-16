-- 将入门充值包从支付宝联调价恢复为正式价格 9.9 元。
-- 只影响后续新建订单；已有订单金额保存在 orders.amount_cents 中，不会被修改。
UPDATE recharge_packages
SET price_cents = 990,
    unit_price_text = '¥0.099/电力'
WHERE code = 'PKG_BASIC';
