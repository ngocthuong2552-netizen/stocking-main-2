import { useState, useCallback, useRef } from "react";

export interface Position {
  qty: number;
  /** Giá vốn trung bình (VND/cổ phiếu) */
  avgCost: number;
}

export interface PlayerTrade {
  id: number;
  side: "buy" | "sell";
  symbol: string;
  qty: number;
  price: number;
  tick: number;
  time: number;
  /** Lãi/lỗ đã thực hiện (chỉ có ở lệnh bán) */
  realized?: number;
}

/** Vốn khởi điểm: 100 triệu VND */
export const START_CASH = 100_000_000;

export function usePortfolio() {
  const [cash, setCash] = useState(START_CASH);
  const [positions, setPositions] = useState<Record<string, Position>>({});
  const [realized, setRealized] = useState(0);
  const [log, setLog] = useState<PlayerTrade[]>([]);
  const idRef = useRef(0);

  const buy = useCallback(
    (symbol: string, qty: number, price: number, tick: number): string | null => {
      if (!isFinite(price) || price <= 0) return "Chưa có giá cho mã này";
      if (qty <= 0) return "Số lượng phải lớn hơn 0";
      const cost = qty * price;
      if (cost > cash) return "Không đủ tiền mặt";

      setCash((c) => c - cost);
      setPositions((prev) => {
        const p = prev[symbol] ?? { qty: 0, avgCost: 0 };
        const newQty = p.qty + qty;
        const newAvg = (p.avgCost * p.qty + price * qty) / newQty;
        return { ...prev, [symbol]: { qty: newQty, avgCost: newAvg } };
      });
      idRef.current += 1;
      setLog((l) =>
        [
          { id: idRef.current, side: "buy" as const, symbol, qty, price, tick, time: Date.now() },
          ...l,
        ].slice(0, 100),
      );
      return null;
    },
    [cash],
  );

  const sell = useCallback(
    (symbol: string, qty: number, price: number, tick: number): string | null => {
      if (!isFinite(price) || price <= 0) return "Chưa có giá cho mã này";
      const p = positions[symbol];
      if (!p || p.qty <= 0) return "Bạn chưa nắm giữ mã này";
      if (qty <= 0) return "Số lượng phải lớn hơn 0";
      if (qty > p.qty) return "Bán quá số lượng đang giữ";

      const proceeds = qty * price;
      const pnl = (price - p.avgCost) * qty;

      setCash((c) => c + proceeds);
      setRealized((r) => r + pnl);
      setPositions((prev) => {
        const cur = prev[symbol];
        const remain = cur.qty - qty;
        const next = { ...prev };
        if (remain <= 0) delete next[symbol];
        else next[symbol] = { qty: remain, avgCost: cur.avgCost };
        return next;
      });
      idRef.current += 1;
      setLog((l) =>
        [
          {
            id: idRef.current,
            side: "sell" as const,
            symbol,
            qty,
            price,
            tick,
            time: Date.now(),
            realized: pnl,
          },
          ...l,
        ].slice(0, 100),
      );
      return null;
    },
    [positions],
  );

  const reset = useCallback(() => {
    setCash(START_CASH);
    setPositions({});
    setRealized(0);
    setLog([]);
    idRef.current = 0;
  }, []);

  return { cash, positions, realized, log, buy, sell, reset };
}
