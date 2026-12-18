import { useEffect, useState } from "react"

/**
 * A token carried in the URL #fragment (never sent to the server). Follows
 * the fragment, so opening another link in the same tab uses the new token.
 */
export function useHashToken() {
  const [token, setToken] = useState(() => window.location.hash.slice(1))
  useEffect(() => {
    const onChange = () => setToken(window.location.hash.slice(1))
    window.addEventListener("hashchange", onChange)
    return () => window.removeEventListener("hashchange", onChange)
  }, [])
  return token
}
