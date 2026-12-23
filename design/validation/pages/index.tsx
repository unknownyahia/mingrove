import { useState } from "react"

type ProbeResult = { ok: boolean; image?: string; checks?: string[] }

export default function CompatibilityPage() {
    const [result, setResult] = useState<ProbeResult | null>(null)
    const [running, setRunning] = useState(false)

    async function runProbe() {
        setRunning(true)
        try {
            const response = await fetch("/api/probe", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sample: "isolated-design-proof" })
            })
            setResult(await response.json())
        } catch {
            setResult({ ok: false })
        } finally {
            setRunning(false)
        }
    }

    return (
        <main>
            <h1>Mingrove design compatibility proof</h1>
            <p>Disposable synthetic fixture</p>
            <button type="button" onClick={runProbe} disabled={running}>
                {running ? "Running checks" : "Run compatibility checks"}
            </button>
            {result?.ok && (
                <>
                    <p role="status">Compatibility checks passed</p>
                    <ul>{result.checks?.map(check => <li key={check}>{check}</li>)}</ul>
                    <img src={result.image} width={16} height={16} alt="Processed fixture image" />
                </>
            )}
            {result && !result.ok && <p role="alert">Compatibility check failed</p>}
        </main>
    )
}
