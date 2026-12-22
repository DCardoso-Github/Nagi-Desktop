import { useId, type ReactNode } from 'react'
import type { Look } from '../Appearance'

/** Decorative landscape built from the active palette. The sample remains selectable text. */
export function ReadingPreview({ look, captions, children, style }: {
  look: Look; captions: boolean; children: ReactNode; style: React.CSSProperties
}) {
  const id = useId()
  return <div className="n-scene" data-palette={look.theme} style={style}>
    <svg aria-hidden="true" className="n-landscape" viewBox="0 0 1000 220" preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".13"/><stop offset=".7" stopColor="currentColor" stopOpacity="0"/>
        </linearGradient>
      </defs>
      <rect width="1000" height="220" fill={'url(#' + id + ')'}/>
      <circle cx="838" cy="96" r="40" fill="#f29278" opacity=".86"/>
      <g fill="currentColor">
        <path opacity=".1" d="M0 84 45 108 88 105 132 130 146 128 220 161 246 155 365 194 529 201 650 170 726 155 800 137 842 129 932 76 1000 42V220H0Z"/>
        <path opacity=".17" d="M485 220 Q645 194 731 131L770 100 789 100Q824 141 940 173L1000 189V220Z"/>
        <path opacity=".32" d="M591 206Q733 169 780 100L789 100Q828 146 966 182L1000 216Z"/>
        <path opacity=".82" fill="var(--surface,var(--panel))" d="M731 131 770 100 789 100 822 129 799 118 802 126 786 114 785 121 778 113 754 134 764 116Z"/>
        <path opacity=".24" d="M0 111 13 107 49 129 73 125 103 145 117 140 195 171 245 173 322 193 451 205 632 204 697 184 721 187 782 168 808 165 844 153 865 155 918 131 950 132 1000 107V220H0Z"/>
        <path opacity=".38" d="M0 137 51 158 85 155 119 175 137 172 229 195 270 197 390 220H0ZM650 220 737 205 755 201 788 199 869 181 903 180 952 162 1000 154V220Z"/>
        <path opacity=".58" d="M0 172 36 185 63 184 127 196 164 205 191 205 258 220H0ZM803 220 859 212 912 203 932 204 953 198 1000 179V220Z"/>
      </g>
      <g fill="none" stroke="currentColor" opacity=".64" strokeWidth="1.6" strokeLinecap="round">
        <path d="M155 86q8 -2 13 3 4 -6 12 -7M180 66q5 0 9 4 3 -5 8 -6M207 83q5 -1 8 2 3 -4 8 -5"/>
      </g>
      <path fill="var(--surface,var(--panel))" opacity=".75" d="M0 155 195 166 0 163ZM1000 139 857 142 1000 146ZM1000 82 821 87 1000 88ZM0 194 345 199 0 197Z"/>
    </svg>
    <div className="n-sample" lang="ja" data-captions={captions}
      style={captions ? { bottom: (8 + look.lift) + '%', background: look.backdrop ? '#020205da' : undefined } : undefined}>
      {children}
    </div>
  </div>
}
