'use strict';
/**
 * MONGOOSE MODELS cho Support Agent.
 * Dùng guard mongoose.models.X để không đăng ký trùng khi server.js load lại.
 */

function build(mongoose) {
  const { Schema } = mongoose;

  // ── CASE: một khiếu nại được agent xử lý ──────────────────
  const supportCaseSchema = new Schema({
    caseId:      { type: String, unique: true, index: true },
    module:      { type: String, enum: ['food', 'laundry', 'cleaning', 'other'], default: 'food', index: true },
    issueType:   { type: String, required: true, index: true },
    severity:    { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
    confidence:  { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },

    orderId:     { type: String, index: true },
    orderRef:    { type: Schema.Types.ObjectId },
    customerId:  { type: Schema.Types.ObjectId, index: true },
    partnerId:   { type: Schema.Types.ObjectId, index: true },   // đối tác / người làm
    partnerType: { type: String, enum: ['partner', 'shipper', null], default: null },
    shipperId:   { type: Schema.Types.ObjectId },

    text:        { type: String, trim: true, maxlength: 2000 },
    evidenceUrls: [{ type: String }],
    hasEvidence: { type: Boolean, default: false },
    claimedItemValue: { type: Number, default: 0 },
    classification: { type: Schema.Types.Mixed, default: {} },
    decision:       { type: Schema.Types.Mixed, default: {} },   // ảnh chụp quyết định + trích dẫn

    status: {
      type: String,
      enum: [
        'awaiting_partner',   // đã thông báo đối tác, chờ phản hồi 24h (DT-6.4)
        'applying',           // đang thi hành tiền (claim nguyên tử, chống áp trùng)
        'auto_applied',       // agent tự áp dụng ngay
        'pending_approval',   // có quyết định nhưng chờ admin duyệt
        'escalated',          // chuyển người thật
        'resolved',           // đã đóng, khách đã được xử lý
        'rejected',           // khiếu nại không có căn cứ
        'closed',             // đóng không phát sinh gì
      ],
      default: 'awaiting_partner',
      index: true,
    },

    refund: {
      amount: { type: Number, default: 0 },
      route:  { type: String, enum: ['none', 'wallet', 'bnpl', 'original_method'], default: 'none' },
      status: { type: String, enum: ['none', 'pending', 'credited', 'reversed', 'manual_required', 'failed'], default: 'none' },
      txRef:  { type: String },
      note:   { type: String },
    },
    deduction: {
      from:   { type: String, enum: ['partner', 'shipper', null], default: null },
      amount: { type: Number, default: 0 },
      status: { type: String, enum: ['none', 'debited', 'pending_statement', 'failed'], default: 'none' },
      ref:    { type: String },
    },
    penalty: {
      level:     { type: String, enum: ['none', 'reminder', 'warning', 'suspend_24h', 'suspend_review', 'fine_fraud'], default: 'none' },
      applied:   { type: Boolean, default: false },
      note:      { type: String },
      fineAmount:{ type: Number, default: 0 },    // khoản phạt gian dối phải nộp đủ mới mở lại nhận đơn (Điều 6.5/7.4)
      restoreAt: { type: Date, default: null },   // hết hạn tạm ngưng 24h thì cron mở lại
    },
    // Khách bị xác minh khiếu nại gian dối (PL-IX-4): { action: 'block_cod', days }
    customerPenalty: { type: Schema.Types.Mixed, default: {} },

    partnerResponse: {
      text:         { type: String, trim: true, maxlength: 2000 },
      evidenceUrls: [{ type: String }],
      at:           Date,
      by:           { type: String },
    },
    adminDecision: {
      by:     { type: String },
      action: { type: String, enum: ['approve', 'reject', 'modify', 'escalate'] },
      note:   { type: String },
      at:     Date,
    },

    // Mốc thời gian
    receivedAt:      { type: Date, default: Date.now },
    partnerDeadline: Date,     // hạn đối tác phản hồi
    confirmBy:       Date,     // 24h xác nhận (DT-6.3)
    resolveBy:       Date,     // 3-7 ngày làm việc
    resolvedAt:      Date,
    slaOverdue:      { type: Boolean, default: false },

    needsReview:     { type: Boolean, default: false },   // agent đã xử lý nhưng cần người xem lại
    source:          { type: String, default: 'app' },
    supportTicketId: { type: Schema.Types.ObjectId },  // ticket gương để admin thấy ở màn hình cũ
    aiDraftReply:    { type: String },
  }, { timestamps: true });

  supportCaseSchema.index({ partnerId: 1, createdAt: -1 });
  supportCaseSchema.index({ status: 1, partnerDeadline: 1 });
  supportCaseSchema.index({ orderId: 1, createdAt: -1 });

  // ── EVENT: nhật ký từng bước (audit trail) ────────────────
  const supportCaseEventSchema = new Schema({
    caseId:  { type: String, index: true },
    type:    { type: String, required: true },  // created | classified | decided | notified | refunded | deducted | partner_responded | escalated | resolved | sla_overdue | error
    actor:   { type: String, default: 'agent' }, // agent | partner | customer | admin | system
    message: { type: String, trim: true, maxlength: 2000 },
    meta:    { type: Schema.Types.Mixed, default: {} },
    at:      { type: Date, default: Date.now, index: true },
  }, { timestamps: false });

  // ── REFUND: khoản hoàn phải chuyển tay (MoMo/PayOS/chuyển khoản) ──
  const supportRefundSchema = new Schema({
    caseId:   { type: String, index: true },
    orderId:  { type: String, index: true },
    customerId: { type: Schema.Types.ObjectId, index: true },
    amount:   { type: Number, required: true, min: 0 },
    method:   { type: String, default: 'original_method' },
    status:   { type: String, enum: ['pending_transfer', 'done', 'rejected'], default: 'pending_transfer', index: true },
    note:     { type: String },
    processedBy: { type: String },
    processedAt: Date,
  }, { timestamps: true });

  // ── DEDUCTION: khoản khấu trừ chờ vào bảng kê đối soát (DT-7.3) ──
  const partnerDeductionSchema = new Schema({
    caseId:    { type: String, index: true },
    ownerId:   { type: Schema.Types.ObjectId, required: true, index: true },
    ownerType: { type: String, enum: ['partner', 'shipper'], required: true },
    amount:    { type: Number, required: true, min: 0 },
    status:    { type: String, enum: ['pending', 'applied', 'cancelled'], default: 'pending', index: true },
    reason:    { type: String },
    statementRef: { type: String },   // mã bảng kê đã gửi đối tác
    note:      { type: String },
  }, { timestamps: true });

  const M = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
  return {
    SupportCase: M('SupportCase', supportCaseSchema),
    SupportCaseEvent: M('SupportCaseEvent', supportCaseEventSchema),
    SupportRefund: M('SupportRefund', supportRefundSchema),
    PartnerDeduction: M('PartnerDeduction', partnerDeductionSchema),
  };
}

module.exports = { build };
