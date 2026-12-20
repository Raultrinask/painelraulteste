import React, { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

export default function VirtualList({
  items,
  estimateSize = 72,
  overscan = 8,
  maxHeight = "calc(100vh - 300px)",
  minHeight = "0px",
  className = "",
  itemGap = 8,
  getItemKey,
  renderItem,
}) {
  const parentRef = useRef(null);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize + itemGap,
    overscan,
    getItemKey: getItemKey
      ? (index) => getItemKey(items[index], index)
      : (index) =>
          items[index]?.id ??
          items[index]?.uiKey ??
          items[index]?._key ??
          index,
  });

  if (!items.length) return null;

  return (
    <div
      ref={parentRef}
      style={{ maxHeight, minHeight }}
      className={`overflow-y-auto overscroll-contain pr-1 ${className}`}
    >
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: "100%",
          position: "relative",
        }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const item = items[virtualRow.index];
          return (
            <div
              key={virtualRow.key}
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${virtualRow.start}px)`,
                paddingBottom: `${itemGap}px`,
              }}
            >
              {renderItem(item, virtualRow.index)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
