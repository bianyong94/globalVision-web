import { useEffect, useState } from "react"
import { Check, CircleX, LoaderCircle, Tv } from "lucide-react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { useAuth } from "../contexts/AuthContext"
import { AccountApiError, confirmTV, inspectTV, type TVChallenge } from "../services/accountApi"
import Profile from "./Profile"

type Phase = "loading" | "ready" | "sending" | "approved" | "denied" | "expired" | "error"
const messages: Record<Phase, [string, string]> = {
  loading: ["正在核对电视", "请保持电视上的二维码页面打开。"],
  ready: ["确认登录电视", "请核对电视上的验证码，仅授权你面前的设备。"],
  sending: ["正在提交", "请稍候…"],
  approved: ["已确认登录", "请稍等几秒，电视将自动登录。现在可以关闭此页面。"],
  denied: ["已取消登录", "本次扫码已取消，电视不会获得你的账号权限。"],
  expired: ["二维码已失效", "请在电视上刷新二维码，然后重新扫码。"],
  error: ["无法核实授权状态", "请先查看电视是否已登录，或检查网络后重试。"],
}
const primary = "block w-full rounded-2xl bg-lime-400 px-5 py-4 text-center font-bold text-[#08090f] transition hover:bg-lime-300 disabled:opacity-50"

export default function TVConfirm() {
  const { user, initialized } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const incoming = new URLSearchParams(location.search).get("code")
  const code = incoming ?? location.state?.tvCode ?? ""
  const valid = typeof code === "string" && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code)
  useEffect(() => {
    if (incoming !== null) {
      navigate("/tv/confirm", { replace: true, state: { tvCode: valid ? code : "" } })
    }
  }, [incoming, navigate, code, valid])
  if (valid && !user) return <Profile tvLogin />
  if (!initialized || incoming !== null) return <div role="status" className="p-8 text-center">正在核对账号…</div>
  return <Authorization key={code + user?.id} code={valid ? code : ""} phone={user?.phone ?? ""} />
}

function Authorization({ code, phone }: { code: string; phone: string }) {
  const [phase, setPhase] = useState<Phase>(code ? "loading" : "expired")
  const [ticket, setTicket] = useState<TVChallenge>()
  const [attempt, setAttempt] = useState(0)
  const [deadline, setDeadline] = useState(0)

  function failure(error: unknown) {
    setPhase(error instanceof AccountApiError && [400, 410].includes(error.status) ? "expired" : "error")
  }

  useEffect(() => {
    if (!code) return
    const controller = new AbortController()
    setPhase("loading")
    inspectTV(code, controller.signal).then((info) => {
      if (controller.signal.aborted) return
      if (info.userCode !== code || !info.deviceName || !(info.expiresIn > 0)) {
        setPhase("expired")
        return
      }
      setTicket(info)
      setDeadline(Date.now() + info.expiresIn * 1000)
      setPhase("ready")
    }).catch((error) => {
      if (!controller.signal.aborted) failure(error)
    })
    return () => controller.abort()
  }, [attempt, code])

  useEffect(() => {
    if (phase !== "ready") return
    const timer = window.setTimeout(() => setPhase("expired"), deadline - Date.now())
    return () => window.clearTimeout(timer)
  }, [deadline, phase])

  async function decide(decision: "approve" | "deny") {
    if (phase !== "ready") return
    if (deadline <= Date.now()) return setPhase("expired")
    setPhase("sending")
    try {
      const result = await confirmTV(code, decision)
      setPhase(result.status === "approved" || result.status === "denied" ? result.status : "error")
    } catch (error) {
      failure(error)
    }
  }

  const [title, hint] = messages[phase]
  const Icon = phase === "approved" ? Check : phase === "loading" || phase === "sending" ? LoaderCircle :
    phase === "ready" ? Tv : CircleX

  return (
    <main className="grid min-h-[100svh] place-items-center bg-[radial-gradient(ellipse_at_top,rgba(163,230,53,.09),transparent_60%)] px-5 py-10 text-white">
      <section className="w-full max-w-sm rounded-[2rem] border border-white/10 bg-[#12141d] p-6 text-center shadow-xl">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-lime-400/10 text-lime-400">
          <Icon size={34} className={phase === "loading" || phase === "sending" ? "animate-spin" : ""} />
        </div>
        <h1 className="mt-6 text-2xl font-bold" aria-live="polite">{title}</h1>
        <p className="my-4 text-sm leading-6 text-white/70">{hint}</p>
        {phase === "ready" && ticket ? (
          <>
            <div className="my-6 rounded-2xl bg-black/25 p-4">
              <p className="break-words text-sm text-white/80"><bdi>{ticket.deviceName}</bdi></p>
              <strong className="my-3 block font-mono text-3xl tracking-wider text-lime-300">{code}</strong>
              <p className="text-sm text-white/70">登录账号 · {phone.slice(0, 3)}****{phone.slice(-4)}</p>
            </div>
            <button className={primary} onClick={() => decide("approve")}>确认登录</button>
            <button className="mt-2 w-full rounded-xl py-3 text-sm text-white/75" onClick={() => decide("deny")}>取消登录</button>
          </>
        ) : phase === "error" ? (
          <button className={primary} onClick={() => setAttempt((n) => n + 1)}>重新检查</button>
        ) : phase !== "loading" && phase !== "sending" ? (
          <Link className={primary} replace to="/profile">返回个人中心</Link>
        ) : null}
      </section>
    </main>
  )
}
