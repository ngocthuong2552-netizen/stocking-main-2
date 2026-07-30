// Coach dựa trên luật (rule-based) cho màn chơi luyện đầu tư.
// Mục tiêu "learn-by-doing": khi người chơi hành động, coach phát hiện lỗi phổ biến
// và trả về lời khuyên NGẮN + một "Bài học" giải thích tại sao.
// Đây là lớp nền; giai đoạn sau có thể thay/bổ sung bằng AI coach.

export type TipLevel = "good" | "info" | "warn";

export interface Tip {
  id: string;
  level: TipLevel;
  title: string;
  message: string;
  /** Đoạn giải thích ngắn — phần "tài liệu học" hiện khi người chơi mở rộng */
  lesson: string;
}

/** Bối cảnh của MỘT lệnh vừa đặt */
export interface OrderContext {
  side: "buy" | "sell";
  symbol: string;
  qty: number;
  price: number;
  /** % thay đổi giá của mã này trong cửa sổ gần đây (vd +6.2 nghĩa là vừa tăng 6,2%) */
  recentChangePct: number;
  /** Giá vốn trung bình nếu đang giữ mã này (chỉ dùng khi bán) */
  avgCost?: number;
  /** Tổng tài sản ròng (tiền + cổ phiếu) tại thời điểm đặt lệnh */
  netWorth: number;
  /** Giá trị vị thế của mã này SAU khi khớp lệnh */
  positionValueAfter: number;
  /** Số lệnh đã đặt trong ~60 giây gần nhất (kể cả lệnh này) */
  tradesLastMinute: number;
}

/** Bối cảnh tổng thể của danh mục */
export interface PortfolioContext {
  netWorth: number;
  cash: number;
  positions: {
    symbol: string;
    value: number;
    /** % lãi/lỗ chưa thực hiện của vị thế (vd -8.5) */
    unrealizedPct: number;
  }[];
}

const FOMO_RUNUP = 5; // tăng > 5% gần đây coi là "đã chạy"
const PANIC_DROP = -4; // giảm > 4% gần đây coi là "đang hoảng"
const CONCENTRATION_ORDER = 0.4; // 1 mã > 40% tài sản sau lệnh = quá tập trung
const CONCENTRATION_PORT = 0.5; // 1 mã > 50% danh mục = rủi ro tập trung
const OVERTRADE = 5; // > 5 lệnh/phút = giao dịch quá dày

/** Đánh giá một lệnh vừa đặt, trả về danh sách lời khuyên (có thể rỗng). */
export function coachOrder(ctx: OrderContext): Tip[] {
  const tips: Tip[] = [];
  const concAfter =
    ctx.netWorth > 0 ? ctx.positionValueAfter / ctx.netWorth : 0;

  // 1) FOMO — mua đuổi khi giá vừa tăng mạnh
  if (ctx.side === "buy" && ctx.recentChangePct >= FOMO_RUNUP) {
    tips.push({
      id: "fomo-buy",
      level: "warn",
      title: "Coi chừng mua đuổi (FOMO)",
      message: `${ctx.symbol} vừa tăng ${ctx.recentChangePct.toFixed(
        1,
      )}% rất nhanh. Mua ngay lúc này là mua đỉnh ngắn hạn — dễ bị "úp bô" khi nhịp tăng hạ nhiệt.`,
      lesson:
        "FOMO (Fear Of Missing Out) là tâm lý sợ bỏ lỡ khiến nhà đầu tư mua đuổi khi giá đã chạy xa. Nhóm 'momentum' và 'HFT' trong mô phỏng thường đẩy giá lên nhanh rồi chốt lời, để lại người mua sau cùng gánh nhịp điều chỉnh. Cách tránh: đặt trước vùng giá muốn mua và kiên nhẫn chờ nhịp chỉnh, thay vì bấm mua vì thấy giá xanh.",
    });
  }

  // 2) Panic sell — bán cắt lỗ khi giá vừa rơi mạnh
  if (
    ctx.side === "sell" &&
    ctx.recentChangePct <= PANIC_DROP &&
    ctx.avgCost !== undefined &&
    ctx.price < ctx.avgCost
  ) {
    tips.push({
      id: "panic-sell",
      level: "warn",
      title: "Coi chừng bán tháo theo hoảng loạn",
      message: `${ctx.symbol} vừa giảm ${Math.abs(
        ctx.recentChangePct,
      ).toFixed(
        1,
      )}% và bạn đang bán DƯỚI giá vốn. Bán đúng lúc thị trường hoảng loạn thường là bán vùng đáy ngắn hạn.`,
      lesson:
        "Bán tháo (panic sell) là phản ứng cảm xúc khi giá lao dốc. Trong mô phỏng, các cú giảm mạnh thường do 'momentum' bán theo đà tạo ra và bật lại sau đó. Hãy tách quyết định khỏi cảm xúc: nếu lý do bạn mua ban đầu vẫn còn, một nhịp giảm ngắn chưa phải lý do để bán. Nếu muốn kiểm soát rủi ro, hãy đặt sẵn mức cắt lỗ TỪ TRƯỚC theo kế hoạch, không quyết định trong lúc hoảng.",
    });
  }

  // 3) Tập trung — dồn quá nhiều vào một mã
  if (ctx.side === "buy" && concAfter >= CONCENTRATION_ORDER) {
    tips.push({
      id: "concentration-order",
      level: "warn",
      title: "Đang dồn quá nhiều vào một mã",
      message: `Sau lệnh này, ${ctx.symbol} chiếm ${(concAfter * 100).toFixed(
        0,
      )}% tài sản của bạn. "Bỏ hết trứng vào một giỏ" khiến một tin xấu duy nhất có thể thổi bay danh mục.`,
      lesson:
        "Đa dạng hóa (diversification) là chia vốn ra nhiều mã/ngành để một sự cố riêng lẻ không đánh sập toàn bộ tài khoản. Nguyên tắc thường dùng: không để một mã vượt 20–30% danh mục. Rủi ro tập trung là lý do nhiều tài khoản F0 'cháy' chỉ vì một cổ phiếu.",
    });
  }

  // 4) Giao dịch quá dày (churn)
  if (ctx.tradesLastMinute >= OVERTRADE) {
    tips.push({
      id: "overtrade",
      level: "info",
      title: "Bạn đang giao dịch quá dày",
      message: `${ctx.tradesLastMinute} lệnh trong một phút. Giao dịch liên tục (lướt sóng) làm phí và trượt giá bào mòn lợi nhuận, và thường là dấu hiệu đang giao dịch theo cảm xúc.`,
      lesson:
        "Overtrading là giao dịch quá nhiều so với cần thiết. Mỗi lệnh đều tốn phí và chịu trượt giá (spread). Nghiên cứu thực tế cho thấy nhóm giao dịch dày đặc thường thua nhóm kiên nhẫn. Hãy giao dịch theo kế hoạch, không theo mỗi nhịp nhấp nháy của bảng giá.",
    });
  }

  // Phản hồi tích cực khi mua khôn ngoan (mua khi giá đang chỉnh, không tập trung)
  if (
    tips.length === 0 &&
    ctx.side === "buy" &&
    ctx.recentChangePct <= 0 &&
    concAfter < CONCENTRATION_ORDER
  ) {
    tips.push({
      id: "good-dip-buy",
      level: "good",
      title: "Vào lệnh hợp lý",
      message: `Bạn mua ${ctx.symbol} khi giá đang chỉnh (${ctx.recentChangePct.toFixed(
        1,
      )}%) và không dồn quá nhiều vào một mã. Đây là kiểu vào lệnh có kỷ luật.`,
      lesson:
        "Mua khi thị trường sợ hãi, bán khi thị trường tham lam là nguyên tắc kinh điển. Kết hợp với quản trị vị thế (không all-in), bạn giữ được bình tĩnh và dư địa để mua thêm nếu giá chỉnh sâu hơn.",
    });
  }

  return tips;
}

/** Đánh giá sức khỏe danh mục tổng thể (hiện thường trực). */
export function coachPortfolio(ctx: PortfolioContext): Tip[] {
  const tips: Tip[] = [];

  // Tất cả bằng tiền mặt
  if (ctx.positions.length === 0) {
    tips.push({
      id: "all-cash",
      level: "info",
      title: "Bạn đang cầm 100% tiền mặt",
      message:
        "Chọn một mã ở danh sách theo dõi và thử vào một lệnh nhỏ để bắt đầu. Bạn học nhanh nhất bằng cách làm.",
      lesson:
        "Cầm tiền mặt không sai — đôi khi 'không làm gì' là quyết định tốt. Nhưng để luyện tập, hãy bắt đầu với vị thế nhỏ (vd 1 lô 100 cp) để quen với cảm giác giá lên/xuống mà không chịu rủi ro lớn.",
    });
    return tips;
  }

  // Tập trung
  const top = [...ctx.positions].sort((a, b) => b.value - a.value)[0];
  if (top && ctx.netWorth > 0 && top.value / ctx.netWorth >= CONCENTRATION_PORT) {
    tips.push({
      id: "port-concentration",
      level: "warn",
      title: "Danh mục quá tập trung",
      message: `${top.symbol} đang chiếm ${(
        (top.value / ctx.netWorth) *
        100
      ).toFixed(0)}% tài sản. Cân nhắc chia bớt sang mã khác để giảm rủi ro.`,
      lesson:
        "Khi một vị thế quá lớn, biến động của riêng nó quyết định toàn bộ tài khoản của bạn. Chia nhỏ sang vài mã khác ngành giúp danh mục 'êm' hơn và bạn ra quyết định tỉnh táo hơn.",
    });
  }

  // Đang gồng lỗ nặng
  const bigLoser = ctx.positions.find((p) => p.unrealizedPct <= -10);
  if (bigLoser) {
    tips.push({
      id: "big-loser",
      level: "info",
      title: `${bigLoser.symbol} đang lỗ ${bigLoser.unrealizedPct.toFixed(1)}%`,
      message:
        "Hãy tự hỏi: nếu hôm nay chưa có mã này, ở giá hiện tại bạn CÓ mua không? Nếu không, có thể bạn đang 'gồng lỗ' vì tiếc, chứ không vì lý do đầu tư.",
      lesson:
        "Thiên kiến 'ngại nhận lỗ' (loss aversion) khiến người ta giữ mã lỗ quá lâu và bán mã lãi quá sớm. Một kỷ luật đơn giản: đặt mức cắt lỗ trước khi mua và tuân thủ nó, để cảm xúc không thay bạn ra quyết định.",
    });
  }

  return tips;
}
