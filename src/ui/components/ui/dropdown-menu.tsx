// shadcn/ui DropdownMenu. Changes to the generated file, all from docs/30:
//
// - the content takes OVERLAY_SAFE.anchored, collisionPadding from
//   useOverlaySafePadding() and renders <OverlayLayer />: the safe area of an
//   anchored overlay is half CSS and half Radix's own collision maths, and the
//   layer is how a portalled subtree announces itself to the app's own
//   click-outside overlays (ui/overlay.tsx). Its layer is OVERLAY_Z.anchored
//   rather than the generated `z-50`: an anchored overlay has to paint over the
//   surface its trigger sits on, and those go well above 50
//   (docs/pitfall/103).
// - Sub, RadioGroup, RadioItem and Shortcut are dropped, and CheckboxItem's
//   indicator with them. They were the only users of lucide-react, which this
//   project does not carry (icons come from base/icons.tsx). Add them back
//   from the registry, with project icons, the day something needs them.
// - CheckboxItem is left with the same box as Item. Without the indicator there
//   is nothing to reserve room for on the left, and a caller that wants a lit
//   state draws it in its own row.
// - the row's own geometry, ITEM_BASE, is this app's and not the generated one.
//   See the comment there.
// - everything that renders a DOM node is a forwardRef. The generated file is
//   written for React 19, where `ref` is an ordinary prop; on React 18 the ref
//   never reaches the Radix part underneath and nothing says so
//   (docs/pitfall/95). Root and Portal stay plain: they render no DOM.

import * as React from "react"
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui"

import { cn } from "@/ui/components/lib/utils"
import {
  OVERLAY_MOTION,
  OVERLAY_SAFE,
  OVERLAY_Z,
  OverlayLayer,
  useOverlaySafePadding,
} from "@/ui/components/ui/overlay"

function DropdownMenu({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  return <DropdownMenuPrimitive.Root data-slot="dropdown-menu" {...props} />
}

function DropdownMenuPortal({
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Portal>) {
  return (
    <DropdownMenuPrimitive.Portal data-slot="dropdown-menu-portal" {...props} />
  )
}

const DropdownMenuTrigger = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Trigger>,
  React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>
>(function DropdownMenuTrigger({ ...props }, ref) {
  return (
    <DropdownMenuPrimitive.Trigger
      ref={ref}
      data-slot="dropdown-menu-trigger"
      {...props}
    />
  )
})

const DropdownMenuContent = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Content>,
  React.ComponentProps<typeof DropdownMenuPrimitive.Content>
>(function DropdownMenuContent(
  { className, sideOffset = 4, collisionPadding, children, ...props },
  ref
) {
  const safePadding = useOverlaySafePadding()
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        ref={ref}
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding ?? safePadding}
        className={cn(
          OVERLAY_Z.anchored,
          "min-w-[8rem] origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-xl border border-border-soft bg-popover p-1 text-popover-foreground shadow-overlay",
          OVERLAY_MOTION.anchored,
          OVERLAY_SAFE.anchored,
          className
        )}
        {...props}
      >
        <OverlayLayer />
        {children}
      </DropdownMenuPrimitive.Content>
    </DropdownMenuPrimitive.Portal>
  )
})

const DropdownMenuGroup = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Group>,
  React.ComponentProps<typeof DropdownMenuPrimitive.Group>
>(function DropdownMenuGroup({ ...props }, ref) {
  return (
    <DropdownMenuPrimitive.Group
      ref={ref}
      data-slot="dropdown-menu-group"
      {...props}
    />
  )
})

// The row, geometry included. The generated box is `px-2 py-1.5 text-sm`, which
// is a 32px row a finger misses, so all three menus in this app used to re-add
// the same 13px/36px/44px string in their own file. It belongs here: the touch
// target of a primitive is the primitive's business (CLAUDE.md, and the same
// place the button and the field keep theirs). No vertical padding of its own,
// so the minimum height is what decides how tall a row is: the compact row's
// token (--row-compact, 36px under a mouse and 44px under a finger), the same
// height and inset as ListRow's compact density (ui/list-row.tsx, docs/ui/1023).
const ITEM_BASE =
  "relative flex w-full min-h-row-compact cursor-pointer items-center gap-2 rounded-lg px-2.5 py-0 text-left text-ui outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"

const DropdownMenuItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Item>,
  React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
    inset?: boolean
    variant?: "default" | "destructive"
  }
>(function DropdownMenuItem(
  { className, inset, variant = "default", ...props },
  ref
) {
  return (
    <DropdownMenuPrimitive.Item
      ref={ref}
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        ITEM_BASE,
        "data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive [&_svg:not([class*='text-'])]:text-muted-foreground data-[variant=destructive]:*:[svg]:text-destructive!",
        className
      )}
      {...props}
    />
  )
})

const DropdownMenuCheckboxItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.CheckboxItem>,
  React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>
>(function DropdownMenuCheckboxItem(
  { className, children, checked, ...props },
  ref
) {
  return (
    <DropdownMenuPrimitive.CheckboxItem
      ref={ref}
      data-slot="dropdown-menu-checkbox-item"
      className={cn(ITEM_BASE, className)}
      checked={checked}
      {...props}
    >
      {children}
    </DropdownMenuPrimitive.CheckboxItem>
  )
})

const DropdownMenuLabel = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Label>,
  React.ComponentProps<typeof DropdownMenuPrimitive.Label> & { inset?: boolean }
>(function DropdownMenuLabel({ className, inset, ...props }, ref) {
  return (
    <DropdownMenuPrimitive.Label
      ref={ref}
      data-slot="dropdown-menu-label"
      data-inset={inset}
      className={cn(
        "px-2 py-1.5 text-sm font-medium data-[inset]:pl-8",
        className
      )}
      {...props}
    />
  )
})

const DropdownMenuSeparator = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Separator>,
  React.ComponentProps<typeof DropdownMenuPrimitive.Separator>
>(function DropdownMenuSeparator({ className, ...props }, ref) {
  return (
    <DropdownMenuPrimitive.Separator
      ref={ref}
      data-slot="dropdown-menu-separator"
      className={cn("-mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  )
})

export {
  DropdownMenu,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
}
