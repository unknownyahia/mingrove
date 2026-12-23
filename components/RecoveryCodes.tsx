import { Copy, Download } from "lucide-react"
import { useState } from "react"
import { Button } from "./ui"

// Recovery codes are shown once (D-21): copy, download and an explicit
// confirmation before continuing.
export function RecoveryCodes({ codes, onContinue }: { codes: string[]; onContinue: () => void }) {
    const [saved, setSaved] = useState(false)
    function download() {
        const blob = new Blob([`Mingrove recovery codes\nEach code works once.\n\n${codes.join("\n")}\n`], { type: "text/plain" })
        const url = URL.createObjectURL(blob)
        const link = document.createElement("a")
        link.href = url
        link.download = "mingrove-recovery-codes.txt"
        link.click()
        URL.revokeObjectURL(url)
    }
    return (
        <div className="stack">
            <ul className="recovery-codes" aria-label="Recovery codes">
                {codes.map(code => <li key={code}>{code}</li>)}
            </ul>
            <div className="row">
                <Button kind="secondary" onClick={() => void navigator.clipboard?.writeText(codes.join("\n"))}><Copy aria-hidden />Copy</Button>
                <Button kind="secondary" onClick={download}><Download aria-hidden />Download</Button>
            </div>
            <label className="checkbox">
                <input type="checkbox" checked={saved} onChange={event => setSaved(event.target.checked)} />
                I've saved my recovery codes
            </label>
            <div><Button className="large" disabled={!saved} onClick={onContinue}>Continue</Button></div>
        </div>
    )
}
