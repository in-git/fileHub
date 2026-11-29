import * as React from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import {
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
  OctagonXIcon,
  Loader2Icon,
} from "lucide-react"

const Toaster = ({ theme = "light", ...props }: ToasterProps) => {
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
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast backdrop-blur-xl shadow-lg border border-border",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
