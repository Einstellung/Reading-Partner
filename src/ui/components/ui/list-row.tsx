// One row of a list, for every list a person clicks through (docs/ui/1023-栅格与
// 节奏.md). Hand-written, not generated: shadcn has no row. Before it every list
// set its own height and padding — nine heights between 28 and 56px — and the
// dense ones had no gap between rows.
//
// Four densities, each a height token from styles.css, so a list is one of
// them rather than a padding of its own:
//
//   compact      36px under a mouse, 44px under a finger; a 2px gap between
//                rows (ListRowGroup) and a rounded fill for hover and the
//                selected row. Side panels: the outline, menus of rows.
//   regular      44px at every pointer, the same fill. Navigation columns.
//   comfortable  48px, edge to edge, hairline separators (ListRowGroup) and a
//                flat fill. Lists that are the page's content.
//   section      a page's own sections (base/PageScaffold.tsx): a compact chip
//                below `lg`, a regular row from `lg`.
//
// A row is a <button> unless `asChild` hands its classes to the element given
// (a Radix trigger, an <a>, an option). `selected` is the lit row; it is also
// read off `aria-current`, `aria-selected` and Radix's `data-state=active`, so
// a row in a tab list lights without the caller saying so twice.

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/utils";

const SELECTED_FILL =
  "data-[selected]:bg-secondary data-[selected]:font-medium data-[selected]:text-secondary-foreground " +
  "data-[state=active]:bg-secondary data-[state=active]:font-medium data-[state=active]:text-secondary-foreground " +
  "can-hover:data-[selected]:hover:bg-secondary can-hover:data-[state=active]:hover:bg-secondary";

export const listRowVariants = cva(
  "relative flex w-full min-w-0 cursor-pointer items-center border-0 bg-transparent text-left text-foreground outline-none select-none " +
    "transition-colors duration-fast ease-standard motion-reduce:transition-none " +
    "focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset " +
    "disabled:cursor-default disabled:opacity-50 aria-disabled:cursor-default aria-disabled:opacity-50",
  {
    variants: {
      density: {
        compact: `min-h-row-compact gap-2 rounded-lg px-2.5 py-1 text-ui can-hover:hover:bg-accent active:bg-accent ${SELECTED_FILL}`,
        regular: `min-h-row gap-2.5 rounded-xl px-3 py-2 text-body can-hover:hover:bg-accent active:bg-accent ${SELECTED_FILL}`,
        comfortable:
          "min-h-row-comfortable gap-3 px-4 py-2.5 text-body can-hover:hover:bg-muted-faint active:bg-muted-faint " +
          "data-[selected]:bg-secondary data-[selected]:text-secondary-foreground",
        section:
          "min-h-row-compact w-auto flex-none justify-start gap-2 rounded-lg px-3 py-1 text-ui font-medium text-muted-foreground " +
          "can-hover:hover:text-foreground " +
          "data-[selected]:bg-card data-[selected]:text-foreground data-[selected]:shadow-raised " +
          "data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-raised " +
          "lg:min-h-row lg:w-full lg:flex-none lg:rounded-xl lg:px-3.5 lg:text-body lg:font-normal " +
          "lg:can-hover:hover:bg-muted-faint " +
          "lg:data-[selected]:bg-secondary lg:data-[selected]:font-medium lg:data-[selected]:shadow-none " +
          "lg:data-[state=active]:bg-secondary lg:data-[state=active]:font-medium lg:data-[state=active]:shadow-none " +
          "lg:can-hover:data-[selected]:hover:bg-secondary lg:can-hover:data-[state=active]:hover:bg-secondary",
      },
    },
    defaultVariants: { density: "compact" },
  },
);

export type ListRowDensity = NonNullable<VariantProps<typeof listRowVariants>["density"]>;

export interface ListRowProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof listRowVariants> {
  asChild?: boolean;
  selected?: boolean;
}

export const ListRow = React.forwardRef<HTMLButtonElement, ListRowProps>(function ListRow(
  { className, density, selected, asChild = false, type, ...props },
  ref,
) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      ref={ref}
      data-slot="list-row"
      data-density={density ?? "compact"}
      data-selected={selected || props["aria-current"] || props["aria-selected"] === true ? "" : undefined}
      type={asChild ? type : (type ?? "button")}
      className={cn(listRowVariants({ density }), className)}
      {...props}
    />
  );
});

// The list around the rows: the 2px gap of the filled densities, the hairlines
// of the comfortable one. A <ul>, or the caller's element under asChild.
export const listRowGroupVariants = cva("m-0 flex list-none flex-col p-0", {
  variants: {
    density: {
      compact: "gap-rows",
      regular: "gap-rows",
      comfortable: "divide-y divide-border-subtle",
      section: "gap-1 lg:gap-rows",
    },
  },
  defaultVariants: { density: "compact" },
});

export const ListRowGroup = React.forwardRef<
  HTMLUListElement,
  React.HTMLAttributes<HTMLUListElement> & VariantProps<typeof listRowGroupVariants> & { asChild?: boolean }
>(function ListRowGroup({ className, density, asChild = false, ...props }, ref) {
  const Comp = asChild ? Slot : "ul";
  return (
    <Comp
      ref={ref}
      data-slot="list-row-group"
      className={cn(listRowGroupVariants({ density }), className)}
      {...props}
    />
  );
});
