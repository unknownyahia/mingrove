import { afterEach, expect } from "vitest"
import { contractProblems } from "../helpers/contract"

// Every JSON response an integration test receives must match the OpenAPI contract.
afterEach(() => {
    const problems = contractProblems.splice(0)
    expect(problems, "responses that do not match design/api/openapi.yaml").toEqual([])
})
