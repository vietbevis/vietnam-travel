// Shared read-only refund presentation. Settlement remains in the existing payment helpers.
const Tx = require('../models/card-transaction.model');
const Card = require('../models/card.model');
const { acceptedReceipt, matchingHex, mongoDate } = require('./ledger-report.helper');
const WALLET_CAP = 50_000_000;
const OBJECT_ID = /^[a-fA-F0-9]{24}$/;
const validAmount = value => Number.isSafeInteger(value) && value > 0 && value <= WALLET_CAP;

const REFUND_UNKNOWN = "Chưa đủ dữ liệu đối soát";
const TX_REF = /^[a-fA-F0-9]{16}$/;

async function orderRefundInfo(order) {
  if (!order.refundTxRef) return null;
  const txRef = TX_REF.test(order.refundTxRef) ? order.refundTxRef : "";
  const info = { statusLabel: REFUND_UNKNOWN };
  const amount = order.paidAmount ?? order.total;
  if (!txRef || !validAmount(amount) || !OBJECT_ID.test(order.customerId || "") ||
      order.status !== "cancel" || order.paymentStatus !== "paid" || order.paymentMethod !== "card") return info;

  const [ledger] = await Tx.aggregate([
    { $match: { txRef, orderId: String(order._id), type: "credit", source: "refund", amount, movedFrom: { $exists: false } } },
    { $graphLookup: {
      from: Tx.collection.name, startWith: "$txRef", connectFromField: "txRef", connectToField: "movedFrom",
      restrictSearchWithMatch: { type: "credit" }, as: "moves"
    } },
    { $project: { _id: 0, rows: {
      $map: { input: { $concatArrays: [["$$ROOT"], "$moves"] }, as: "row", in: {
        txRef: "$$row.txRef", cardId: "$$row.cardId", movedFrom: "$$row.movedFrom", amount: "$$row.amount",
        source: "$$row.source", status: "$$row.status", failReason: "$$row.failReason",
        capHeld: mongoDate("$$row.capHeldAt"), signed: matchingHex("$$row.signedOpId", 24),
        chipConfirmed: acceptedReceipt("$$row.")
      } }
    } } }
  ]);
  if (!ledger) return info;

  const [root, ...moves] = ledger.rows;
  const cards = await Card.find({
    cardId: { $in: ledger.rows.map(row => row.cardId) }, ownerId: order.customerId, cardType: "customer"
  }).select("cardId balance status isCurrent revokedReason replacement.completedAt").lean();
  const byCardId = new Map(cards.map(card => [card.cardId, card]));
  if (!byCardId.has(root.cardId)) return info;
  info.txRef = root.txRef;
  info.amount = amount;

  const byPredecessor = new Map();
  for (const move of moves) {
    if (!TX_REF.test(move.txRef) || move.amount !== amount || move.source !== "refund" ||
        !byCardId.has(move.cardId) || byPredecessor.has(move.movedFrom)) return info;
    byPredecessor.set(move.movedFrom, move);
  }
  let leaf = root;
  let traversed = 0;
  while (leaf.status === "failed" && leaf.failReason === "moved") {
    leaf = byPredecessor.get(leaf.txRef);
    if (!leaf || ++traversed > moves.length) return info;
  }
  if (traversed !== moves.length || leaf.failReason === "moved") return info;

  info.leafTxRef = leaf.txRef;
  if (leaf.chipConfirmed) {
    info.statusLabel = "Đã ghi lên thẻ";
  } else if (leaf.status === "failed" && leaf.failReason === "refunded") {
    const payouts = await Tx.find({
      cardId: leaf.cardId, type: "debit", source: "refund", amount, status: "done", movedFrom: leaf.txRef
    }).select("txRef").limit(2).lean();
    if (payouts.length === 1 && TX_REF.test(payouts[0].txRef)) {
      info.payoutTxRef = payouts[0].txRef;
      info.statusLabel = "Đã hoàn tiền mặt khi thu hồi thẻ";
    }
  } else if (leaf.signed && ["sent", "pending-card", "failed"].includes(leaf.status)) {
    info.statusLabel = "Đã ký lệnh, chờ đối soát biên nhận chip";
  } else if (leaf.status === "pending-card") {
    const card = byCardId.get(leaf.cardId);
    if (card.status === "revoked" && card.revokedReason === "replaced" && !card.replacement?.completedAt) {
      info.statusLabel = "Chờ hoàn tất cấp lại thẻ";
    } else if (card.status === "locked" && card.isCurrent) {
      info.statusLabel = "Thẻ đang khóa, chờ mở khóa và đồng bộ";
    } else if (card.status === "active" && card.isCurrent) {
      info.statusLabel = leaf.capHeld && Number.isSafeInteger(card.balance) && card.balance + amount > WALLET_CAP
        ? "Đang giữ do vượt hạn mức ví, chờ đối soát"
        : "Chờ ghi lên thẻ ở lần cắm thẻ tiếp theo";
    }
  } else if (leaf.status === "reconciliation") {
    info.statusLabel = "Chờ đối soát";
  }
  return info;
}

module.exports = { orderRefundInfo };
