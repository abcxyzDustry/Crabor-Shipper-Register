require('dotenv').config();
const mongoose = require('mongoose');
const schema = new mongoose.Schema({ agent: String, question: String, answer: String, category: String, enabled: Boolean }, { timestamps: true });
const TrainingQA = mongoose.models.TrainingQA || mongoose.model('TrainingQA', schema);
(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000, dbName: 'crabor' });
    const items = await TrainingQA.find({ enabled: true, $or: [{ agent: 'all' }, { agent: 'agent' }] }).sort({ createdAt: -1 }).limit(40).lean();
    const lines = items.map(t => '- Hỏi: "' + t.question + '"\n  Trả lời: ' + t.answer);
    const out = '\n\n─── DỮ LIỆU ĐƯỢC QUẢN TRỊ VIÊN ĐÀO TẠO (hãy nhớ và tuân thủ khi gặp câu tương tự) ───\n' + lines.join('\n');
    console.log('PROMPT SECTION LENGTH:', out.length);
    console.log('--- first 700 chars ---');
    console.log(out.slice(0, 700));
  } catch (e) { console.error('ERROR:', e.message); process.exitCode = 1; }
  finally { await mongoose.disconnect(); }
})();