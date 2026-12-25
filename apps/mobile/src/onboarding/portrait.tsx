import Svg, { Circle, G, Path } from "react-native-svg"

import { useTokens } from "@/hooks/use-tokens"

/**
 * The welcome screen's drawing: a performer turned up into the light, framed by the viewfinder from
 * the logo, whose Safelight dot is the earring. Fills its container and keeps its shape. Decorative.
 */
export function Portrait() {
  const { color } = useTokens()
  return (
    <Svg width="100%" height="100%" viewBox="-48 14 324 342" fill="none">
      <G stroke={color.text} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        {/* Crop marks */}
        <Path d="M-44 48V18H-14M242 18H272V48M272 322V352H242M-14 352H-44V322" />
        <G transform="rotate(-14 140 200)">
          {/* Face, from the hairline round to the jaw */}
          <Path d="M150 66C175 70 192 90 195 114C196 122 193 128 196 135L216 166C220 173 216 178 209 180L203 182C202 187 210 189 210 195C210 199 204 201 201 202C206 204 209 208 207 213C205 217 200 218 200 223C200 229 205 233 203 241C200 253 187 257 175 256C165 255 157 252 150 247" />
          {/* Throat and chest, then nape and back */}
          <Path d="M150 247C149 266 153 282 167 291C184 301 206 302 222 318" />
          <Path d="M94 205C101 232 99 256 87 274C75 291 52 298 38 312" />
          {/* Closed eye, brow, ear */}
          <Path d="M164 140C170 147 180 148 187 143" />
          <Path d="M161 121C168 114 177 113 185 117" />
          <Path d="M124 164C132 152 146 158 143 172C141 182 132 188 126 184" />
          {/* Hair and bun */}
          <Path
            fill={color.text}
            d="M150 66C118 52 78 70 68 108C60 142 68 178 88 202C92 207 98 206 102 202C113 192 119 182 120 168C122 150 128 142 138 130C152 114 158 92 150 66Z"
          />
          <Path fill={color.text} d="M72 92C50 98 28 86 28 64C28 44 46 32 64 36C82 40 92 54 90 70Z" />
          <Circle cx={131} cy={199} r={6} fill={color.accent} stroke="none" />
        </G>
      </G>
    </Svg>
  )
}
