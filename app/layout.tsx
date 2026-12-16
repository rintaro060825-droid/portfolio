import type { Metadata } from "next";
import Header from "./Header";
import BackgroundVideo from "@/components/BackgroundVideo";
import { ADOBE_KIT_ID, ADOBE_FONT_FAMILY, adobeFontEnabled } from "@/lib/fonts";
import "./globals.css";

const title = "Rintaro Toda";
const description =
  "Photography, retouching, video and design by Rintaro Toda.";

// Link previews on social media use app/opengraph-image.png
export const metadata: Metadata = {
  metadataBase: new URL("https://portfolio-rintaro1.vercel.app"),
  title,
  description,
  openGraph: { title, description, siteName: title, type: "website" },
  twitter: { card: "summary_large_image", title, description },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
      style={
        adobeFontEnabled
          ? ({ "--font-adobe": `"${ADOBE_FONT_FAMILY}"` } as React.CSSProperties)
          : undefined
      }
    >
      {adobeFontEnabled && (
        <head>
          <link
            rel="stylesheet"
            href={`https://use.typekit.net/${ADOBE_KIT_ID}.css`}
          />
        </head>
      )}
      <body className="min-h-full flex flex-col">
        <BackgroundVideo />
        <Header />
        {children}
      </body>
    </html>
  );
}
