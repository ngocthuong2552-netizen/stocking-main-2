"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SIM_SYMBOLS, SIM_STOCKS } from "../../utils/stockData";
import {
  coachOrder,
  coachPortfolio,
  type Tip,
} from "../../utils/coach";
import { START_CASH, type Position, type PlayerTrade } from "../../hooks/usePortfolio";

interface PlayTabProps {
  livePrices: Record<string, number>;
  isRunning: boolean;
  tick: number;
  onToggleRun: () => void;
  cash: number;
  positions: Record<string, Position>;
  realized: number;
  log: PlayerTrade[];
  buy: (symbol: string, qty: number, price: number, tick: number) => string | null;
  sell: (symbol: string, qty: number, price: number, tick: number) => string | null;
  resetPortfolio: () => void;
}

const fmt = (n: number) =>
  new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(
    Math.round(n),
  );

const WATCH_COUNT = 14; // số mã hiển thị trong danh sách theo dõi

export default function PlayTab({
  livePrices,
  isRunning,
  tick,
  onToggleRun,
  cash,
  positions,
  realized,
  log,
  buy,
  sell,
  resetPortfolio,
}: PlayTabProps) {
  const nameOf = useMemo(() => {
    const m: Record<string, string> = {};
    for (const s of SIM_STOCKS) m[s.symbol] = s.name;
    return m;
  }, []);

  const watchlist = useMemo(() => SIM_SYMBOLS.slice(0, WATCH_COUNT), []);

  const [selected, setSelected] = useState<string>("");
  const [qty, setQty] = useState<number>(100);
  const [actionTips, setActionTips] = useState<Tip[]>([]);
  const [flash, setFlash] = useState<string | null>(null);

  // Mã đang chọn: nếu chưa chọn thì lấy mã đầu danh sách (tính khi render, không cần effect)
  const activeSymbol = selected || watchlist[0] || "";

  // Giữ bản livePrices mới nhất trong ref để bộ đếm giờ đọc được mà không phụ thuộc render
  const livePricesRef = useRef(livePrices);
  useEffect(() => {
    livePricesRef.current = livePrices;
  }, [livePrices]);

  // Lịch sử giá ngắn để tính "nhịp gần đây" cho từng mã.
  // Lấy mẫu mỗi giây trong interval (setState trong callback là hợp lệ) rồi lưu % thay đổi vào state.
  const histRef = useRef<Record<string, number[]>>({});
  const [changePct, setChangePct] = useState<Record<string, number>>({});
  useEffect(() => {
    const id = setInterval(() => {
      const lp = livePricesRef.current;
      const h = histRef.current;
      const next: Record<string, number> = {};
      for (const sym of Object.keys(lp)) {
        const p = lp[sym];
        if (!isFinite(p) || p <= 0) continue;
        if (!h[sym]) h[sym] = [];
        h[sym].push(p);
        if (h[sym].length > 12) h[sym].shift();
        const arr = h[sym];
        next[sym] =
          arr.length >= 2 && arr[0] > 0
            ? ((arr[arr.length - 1] - arr[0]) / arr[0]) * 100
            : 0;
      }
      setChangePct(next);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const recentChangePct = (sym: string): number => changePct[sym] ?? 0;

  const holdingsValue = useMemo(() => {
    let v = 0;
    for (const sym of Object.keys(positions)) {
      const px = livePrices[sym] ?? positions[sym].avgCost;
      v += positions[sym].qty * px;
    }
    return v;
  }, [positions, livePrices]);

  const netWorth = cash + holdingsValue;
  const totalReturnPct = ((netWorth - START_CASH) / START_CASH) * 100;

  const price = livePrices[activeSymbol] ?? 0;
  const orderValue = qty * price;

  const showFlash = (msg: string) => {
    setFlash(msg);
    window.setTimeout(() => setFlash(null), 2600);
  };

  const runCoachForOrder = (side: "buy" | "sell") => {
    const px = livePrices[activeSymbol] ?? 0;
    const pos = positions[activeSymbol];
    const curQty = pos?.qty ?? 0;
    const posQtyAfter = side === "buy" ? curQty + qty : Math.max(0, curQty - qty);
    const tradesLastMinute =
      log.filter((t) => Date.now() - t.time < 60_000).length + 1;
    const tips = coachOrder({
      side,
      symbol: activeSymbol,
      qty,
      price: px,
      recentChangePct: recentChangePct(activeSymbol),
      avgCost: pos?.avgCost,
      netWorth,
      positionValueAfter: posQtyAfter * px,
      tradesLastMinute,
    });
    setActionTips(tips);
  };

  const handleBuy = () => {
    const err = buy(activeSymbol, qty, livePrices[activeSymbol] ?? 0, tick);
    if (err) {
      showFlash("⚠ " + err);
      return;
    }
    runCoachForOrder("buy");
    showFlash(`✓ Đã mua ${qty} ${activeSymbol}`);
  };

  const handleSell = () => {
    const err = sell(activeSymbol, qty, livePrices[activeSymbol] ?? 0, tick);
    if (err) {
      showFlash("⚠ " + err);
      return;
    }
    runCoachForOrder("sell");
    showFlash(`✓ Đã bán ${qty} ${activeSymbol}`);
  };

  const portfolioTips = useMemo(() => {
    return coachPortfolio({
      netWorth,
      cash,
      positions: Object.keys(positions).map((sym) => {
        const px = livePrices[sym] ?? positions[sym].avgCost;
        const value = positions[sym].qty * px;
        const cost = positions[sym].qty * positions[sym].avgCost;
        const unrealizedPct = cost > 0 ? ((value - cost) / cost) * 100 : 0;
        return { symbol: sym, value, unrealizedPct };
      }),
    });
  }, [positions, livePrices, cash, netWorth]);

  const allTips = [...actionTips, ...portfolioTips];

  // ----- Màn hình chờ khi chưa chạy phiên -----
  if (!isRunning && Object.keys(livePrices).length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-5 py-20 text-center">
        <div className="text-5xl">🎮</div>
        <div className="text-lg font-bold text-slate-100">
          Sàn tập đầu tư PoliSim
        </div>
        <div className="max-w-md text-slate-400 leading-relaxed">
          Bạn có <span className="text-emerald-400 font-bold">{fmt(START_CASH)} ₫</span>{" "}
          tiền ảo. Thị trường bên dưới là 50 mã do 1.000 nhà đầu tư AI (giá trị,
          momentum, HFT, noise) giao dịch theo thời gian thực — giá sẽ tự phản
          ứng, không phải replay lịch sử. Khi bạn mắc lỗi, Coach sẽ nhắc và dạy
          luôn.
        </div>
        <button
          onClick={onToggleRun}
          className="mt-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold transition-colors cursor-pointer"
        >
          ▶ Bắt đầu phiên giao dịch
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Thanh trạng thái tài khoản */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <StatCard label="Tài sản ròng" value={`${fmt(netWorth)} ₫`} big />
        <StatCard
          label="Tổng lãi/lỗ"
          value={`${totalReturnPct >= 0 ? "+" : ""}${totalReturnPct.toFixed(2)}%`}
          tone={totalReturnPct >= 0 ? "up" : "down"}
          big
        />
        <StatCard label="Tiền mặt" value={`${fmt(cash)} ₫`} />
        <StatCard
          label="Đã chốt lời/lỗ"
          value={`${realized >= 0 ? "+" : ""}${fmt(realized)} ₫`}
          tone={realized >= 0 ? "up" : "down"}
        />
      </div>

      {flash && (
        <div className="px-3 py-2 rounded bg-slate-800 border border-slate-700 text-slate-200 text-xs">
          {flash}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Danh sách theo dõi */}
        <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-800 text-gray-500 uppercase tracking-wide">
            Danh sách theo dõi
          </div>
          <div className="max-h-[360px] overflow-y-auto">
            {watchlist.map((sym) => {
              const px = livePrices[sym] ?? 0;
              const chg = recentChangePct(sym);
              const up = chg >= 0;
              const isSel = sym === activeSymbol;
              return (
                <button
                  key={sym}
                  onClick={() => setSelected(sym)}
                  className={`w-full flex items-center justify-between px-3 py-2 text-left border-b border-slate-800/60 transition-colors cursor-pointer ${
                    isSel ? "bg-blue-900/30" : "hover:bg-slate-800/60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-slate-100 font-bold">{sym}</div>
                    <div className="text-gray-600 truncate max-w-[150px]">
                      {nameOf[sym] ?? ""}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-slate-200">{fmt(px)}</div>
                    <div className={up ? "text-emerald-400" : "text-red-400"}>
                      {up ? "▲" : "▼"} {Math.abs(chg).toFixed(2)}%
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Phiếu đặt lệnh */}
        <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-lg p-3 flex flex-col gap-3">
          <div className="text-gray-500 uppercase tracking-wide">Đặt lệnh</div>
          <div>
            <div className="text-slate-100 text-base font-bold">{activeSymbol}</div>
            <div className="text-gray-600 truncate">{nameOf[activeSymbol] ?? ""}</div>
          </div>
          <div className="flex items-end justify-between">
            <div>
              <div className="text-gray-600">Giá hiện tại</div>
              <div className="text-xl font-bold text-slate-100">{fmt(price)} ₫</div>
            </div>
            <div
              className={`${
                recentChangePct(activeSymbol) >= 0 ? "text-emerald-400" : "text-red-400"
              }`}
            >
              {recentChangePct(activeSymbol) >= 0 ? "▲" : "▼"}{" "}
              {Math.abs(recentChangePct(activeSymbol)).toFixed(2)}%
            </div>
          </div>

          <div>
            <div className="text-gray-600 mb-1">Số lượng (cổ phiếu)</div>
            <input
              type="number"
              min={100}
              step={100}
              value={qty}
              onChange={(e) =>
                setQty(Math.max(0, parseInt(e.target.value || "0", 10)))
              }
              className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-slate-100 outline-none focus:border-blue-500"
            />
            <div className="flex gap-1.5 mt-1.5">
              {[100, 500, 1000].map((q) => (
                <button
                  key={q}
                  onClick={() => setQty(q)}
                  className="flex-1 py-1 bg-slate-800 hover:bg-slate-700 rounded text-gray-300 cursor-pointer"
                >
                  {q}
                </button>
              ))}
              <button
                onClick={() => {
                  if (price > 0) setQty(Math.floor(cash / price / 100) * 100);
                }}
                className="flex-1 py-1 bg-slate-800 hover:bg-slate-700 rounded text-gray-300 cursor-pointer"
              >
                Tối đa
              </button>
            </div>
          </div>

          <div className="flex justify-between text-gray-500">
            <span>Giá trị lệnh</span>
            <span className="text-slate-200">{fmt(orderValue)} ₫</span>
          </div>

          <div className="flex gap-2 mt-1">
            <button
              onClick={handleBuy}
              className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded font-bold transition-colors cursor-pointer"
            >
              MUA
            </button>
            <button
              onClick={handleSell}
              className="flex-1 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded font-bold transition-colors cursor-pointer"
            >
              BÁN
            </button>
          </div>

          <button
            onClick={resetPortfolio}
            className="text-gray-600 hover:text-gray-400 underline text-xs mt-1 cursor-pointer"
          >
            ↺ Làm lại từ đầu (100 triệu)
          </button>
        </div>

        {/* Coach */}
        <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-lg p-3">
          <div className="text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1.5">
            <span>🧑‍🏫</span> Coach
          </div>
          {allTips.length === 0 ? (
            <div className="text-gray-600 leading-relaxed">
              Chưa có cảnh báo nào. Cứ thử vào lệnh — Coach sẽ phân tích và nhắc
              bạn khi phát hiện lỗi thường gặp (mua đuổi, bán tháo, all-in…).
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {allTips.map((t) => (
                <TipCard key={t.id} tip={t} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Danh mục đang giữ */}
      <div className="bg-slate-900 border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-3 py-2 border-b border-slate-800 text-gray-500 uppercase tracking-wide">
          Danh mục đang giữ
        </div>
        {Object.keys(positions).length === 0 ? (
          <div className="px-3 py-4 text-gray-600">
            Bạn chưa nắm giữ mã nào. Chọn một mã và bấm MUA để bắt đầu.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-gray-600">
                <tr className="border-b border-slate-800">
                  <th className="px-3 py-2 font-normal">Mã</th>
                  <th className="px-3 py-2 font-normal text-right">SL</th>
                  <th className="px-3 py-2 font-normal text-right">Giá vốn</th>
                  <th className="px-3 py-2 font-normal text-right">Giá TT</th>
                  <th className="px-3 py-2 font-normal text-right">Giá trị</th>
                  <th className="px-3 py-2 font-normal text-right">Lãi/Lỗ</th>
                </tr>
              </thead>
              <tbody>
                {Object.keys(positions).map((sym) => {
                  const p = positions[sym];
                  const px = livePrices[sym] ?? p.avgCost;
                  const value = p.qty * px;
                  const cost = p.qty * p.avgCost;
                  const pnl = value - cost;
                  const pnlPct = cost > 0 ? (pnl / cost) * 100 : 0;
                  const up = pnl >= 0;
                  return (
                    <tr key={sym} className="border-b border-slate-800/60">
                      <td className="px-3 py-2 text-slate-100 font-bold">{sym}</td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {fmt(p.qty)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {fmt(p.avgCost)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {fmt(px)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-200">
                        {fmt(value)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-bold ${
                          up ? "text-emerald-400" : "text-red-400"
                        }`}
                      >
                        {up ? "+" : ""}
                        {fmt(pnl)}
                        <span className="text-gray-600 font-normal">
                          {" "}
                          ({up ? "+" : ""}
                          {pnlPct.toFixed(1)}%)
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Nhật ký lệnh */}
      {log.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-800 text-gray-500 uppercase tracking-wide">
            Nhật ký lệnh
          </div>
          <div className="max-h-[180px] overflow-y-auto">
            {log.slice(0, 20).map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800/60"
              >
                <span
                  className={`font-bold ${
                    t.side === "buy" ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {t.side === "buy" ? "MUA" : "BÁN"} {t.qty} {t.symbol}
                </span>
                <span className="text-gray-500">@ {fmt(t.price)} ₫</span>
                {t.realized !== undefined && (
                  <span
                    className={
                      t.realized >= 0 ? "text-emerald-400" : "text-red-400"
                    }
                  >
                    {t.realized >= 0 ? "+" : ""}
                    {fmt(t.realized)} ₫
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  tone,
  big,
}: {
  label: string;
  value: string;
  tone?: "up" | "down";
  big?: boolean;
}) {
  const color =
    tone === "up"
      ? "text-emerald-400"
      : tone === "down"
        ? "text-red-400"
        : "text-slate-100";
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2">
      <div className="text-gray-600 uppercase tracking-wide">{label}</div>
      <div className={`${big ? "text-lg" : "text-sm"} font-bold ${color}`}>
        {value}
      </div>
    </div>
  );
}

function TipCard({ tip }: { tip: Tip }) {
  const [open, setOpen] = useState(false);
  const border =
    tip.level === "warn"
      ? "border-amber-600/60"
      : tip.level === "good"
        ? "border-emerald-600/60"
        : "border-slate-700";
  const icon = tip.level === "warn" ? "⚠️" : tip.level === "good" ? "✅" : "💡";
  return (
    <div className={`rounded border ${border} bg-slate-950/40 p-2.5`}>
      <div className="flex items-start gap-1.5">
        <span>{icon}</span>
        <div className="flex-1">
          <div className="text-slate-100 font-bold">{tip.title}</div>
          <div className="text-slate-400 leading-relaxed mt-0.5">
            {tip.message}
          </div>
          <button
            onClick={() => setOpen((v) => !v)}
            className="text-blue-400 hover:text-blue-300 mt-1.5 cursor-pointer"
          >
            {open ? "▲ Ẩn bài học" : "📖 Bài học"}
          </button>
          {open && (
            <div className="text-slate-400 leading-relaxed mt-1.5 pt-1.5 border-t border-slate-800">
              {tip.lesson}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
