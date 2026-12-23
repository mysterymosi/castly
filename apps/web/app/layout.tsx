import type { Metadata } from "next"
import { Inter_Tight } from "next/font/google"

import "@workspace/ui/globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { siteUrl } from "@/lib/env"
import { initWebSentry } from "@/lib/sentry"
import { cn } from "@workspace/ui/lib/utils"
import { webThemeCss } from "@workspace/ui-tokens"

initWebSentry()

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: "Castly",
}

// `vietnamese` carries ẹ and ọ, and `latin-ext` ṣ and ǹ: Yoruba, Igbo and Hausa names need all three.
// One family for everything: headings (`font-heading`) fall back to it as no display face is set.
// The italic is for a film's title in a credit line and the one emphasised word in a headline.
const fontSans = Inter_Tight({
  subsets: ["latin", "latin-ext", "vietnamese"],
  style: ["normal", "italic"],
  variable: "--font-sans",
})

/** The brand palette from @workspace/ui-tokens, scoped to `html.castly` so the shared shadcn base stays neutral elsewhere. */
const brandTheme = webThemeCss("castly")

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn("castly antialiased font-sans", fontSans.variable)}
    >
      <head>
        <style dangerouslySetInnerHTML={{ __html: brandTheme }} />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
