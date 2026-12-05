import * as React from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import {
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
  OctagonXIcon,
  Loader2Icon,
} from "lucide-react"
import {
  GLOBAL_TOAST_POSITION,
  GLOBAL_TOAST_Z_INDEX,
} from "@/src/utils/toast"

const Toaster = ({
  theme = "light",
  style,
  toastOptions,
  ...props
}: ToasterProps) => {
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-[#34C759]" />,
        info: <InfoIcon className="size-4 text-[#007AFF]" />,
        warning: <TriangleAlertIcon className="size-4 text-[#FF9500]" />,
        error: <OctagonXIcon className="size-4 text-[#FF3B30]" />,
        loading: <Loader2Icon className="size-4 animate-spin text-[#007AFF]" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "0.75rem",
          ...style,
          zIndex: GLOBAL_TOAST_Z_INDEX,
        } as React.CSSProperties
      }
      toastOptions={{
        ...toastOptions,
        classNames: {
          ...toastOptions?.classNames,
          toast: [
            toastOptions?.classNames?.toast,
            "cn-toast backdrop-blur-xl shadow-lg border border-border",
            "z-[2147483647]",
          ]
            .filter(Boolean)
            .join(" "),
        },
      }}
      {...props}
      position={GLOBAL_TOAST_POSITION}
    />
  )
}

export { Toaster, Toaster as GlobalToaster }
