/// <reference types="vite/client" />
import { registerAllJobHandlers } from "../../lib/server/worker/handlers"
import { type Handler, router, routesFromModules, startServer } from "./http"

// Every pages/api route behind one in-process server.
const modules = import.meta.glob("../../pages/api/**/*.ts", { eager: true }) as Record<string, { default: Handler }>

export function apiModules() {
    return modules
}

export async function startApp() {
    registerAllJobHandlers()
    return startServer(router(routesFromModules(modules)))
}
