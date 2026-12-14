import { useId, type SVGProps } from 'react'

type MarkProps = SVGProps<SVGSVGElement> & { size?: number }

export function BrandMark({ size = 34, ...props }: MarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true" {...props}>
      <path d="m20 2 16 9v18l-16 9-16-9V11Z" fill="#6d52b1" stroke="#b29add" strokeWidth="1.4" />
      <path d="m5 12 15 8 15-8-15-8Z" fill="#aa88ed" />
      <path d="m20 20 15-8v16l-15 9Z" fill="#4b387e" />
      <path
        d="M3 23h9l5-10 5 16 4-11 3 4h8"
        fill="none"
        stroke="#fff"
        strokeWidth="2.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

const ports = [
  { x: 72, y: 75, path: 'M83 81l30 16 21-11 32 18' },
  { x: 102, y: 165, path: 'M112 160l40-22v-11l23-13' },
  { x: 330, y: 56, path: 'M319 62l-26 14-16-8-40 22' },
  { x: 335, y: 150, path: 'M324 144l-34-19-13 7-36-20' },
]

/** A static architecture illustration, independent of live incident state. */
export function AgentBlueprint(props: SVGProps<SVGSVGElement>) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const glow = `${id}-floor`
  const grid = `${id}-grid`
  return (
    <svg viewBox="0 0 400 204" fill="none" aria-hidden="true" {...props}>
      <defs>
        <radialGradient id={glow}>
          <stop stopColor="#5848BF" stopOpacity=".52" />
          <stop offset="1" stopColor="#5848BF" stopOpacity="0" />
        </radialGradient>
        <pattern id={grid} width="42" height="24" patternUnits="userSpaceOnUse">
          <path d="m0 0 42 24M42 0 0 24" stroke="#7771B6" strokeOpacity=".19" strokeWidth=".7" />
        </pattern>
      </defs>
      <ellipse cx="208" cy="118" rx="165" ry="85" fill={`url(#${glow})`} />
      <path d="M0 115 203 0l196 111-164 93H153Z" fill={`url(#${grid})`} />
      <g stroke="#6C64A5" strokeWidth="1" strokeDasharray="3 5">
        <path d="m32 102 52 29 32-17 32 18m130-35 32-17 39 22 28-16M145 44l29 17 12-7m68 100 27 15 24-14" />
      </g>
      {ports.map(({ x, y, path }, i) => (
        <g key={x}>
          <path d={path} stroke={i === 1 || i === 2 ? '#72B7D8' : '#A397F7'} strokeWidth="1.6" />
          <g transform={`translate(${x} ${y})`} strokeLinejoin="round">
            <path d="m-13 0 13-7 13 7v5L0 12l-13-7Z" fill="#26243E" stroke="#77709C" />
            <path d="m-13 0 13 7 13-7M0 7v5" stroke="#9D96C5" />
            <path d="m-7 0 7-3.8L7 0 0 4Z" fill={i === 1 || i === 2 ? '#81D9E2' : '#B9ADFF'} />
          </g>
        </g>
      ))}
      <g strokeLinejoin="round">
        <path d="m141 118 63-35 65 36-65 37Z" stroke="#8875D5" strokeDasharray="3 4" />
        <path d="m152 113 52-30 53 30v12l-53 30-52-30Z" fill="#2D284D" stroke="#80749E" />
        <path d="m152 113 52 30 53-30m-53 30v12" stroke="#998BBC" />
        <path d="m152 102 52-30 53 30v8l-53 30-52-30Z" fill="#403568" stroke="#9E91C4" />
        <path d="m152 102 52 30 53-30m-53 30v8" stroke="#B2A3D7" />
        <path d="m152 91 52-30 53 30v7l-53 30-52-30Z" fill="#625391" stroke="#C4B7FF" />
        <path d="m152 91 52 30 53-30m-53 30v7" stroke="#DBD0FF" />
        <path d="m154 77 50-28 51 28v7l-51 29-50-29Z" fill="#745FD4" stroke="#C4B6FF" />
        <path d="m154 77 50 29 51-29-51-28Z" fill="#A18DFC" stroke="#EEE9FF" />
        <path d="m163 77 41-23 42 23-42 24Z" stroke="#D9CFFF" />
        <path
          d="m181 75 12 7 9-5 5 7 4-15 5 8 9-5"
          stroke="#FFF"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="m207 146 5-3m3-2 5-3m3-2 5-3"
          stroke="#68E1E9"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}
