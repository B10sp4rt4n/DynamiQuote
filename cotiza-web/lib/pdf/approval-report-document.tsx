import { Document, Font, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { existsSync } from "node:fs";
import path from "node:path";
import { APPROVAL_CASE_STATES, approvalTimestamp, isApprovalHistory, isApprovalPending, isApprovalRejected } from "@/lib/domain/approval-worklist";
import { APPROVAL_REPORT_SCOPES, type ApprovalReport } from "@/lib/domain/approval-report";

const fontDirectory = [path.join(process.cwd(), "public/fonts"), path.join(process.cwd(), "cotiza-web/public/fonts")]
  .find(folder => existsSync(path.join(folder, "CotizaSans-Regular.ttf")));
if (!fontDirectory) throw new Error("No se encontraron las fuentes del reporte");
Font.register({ family: "ApprovalReportSans", fonts: [
  { src: path.join(fontDirectory, "CotizaSans-Regular.ttf") },
  { src: path.join(fontDirectory, "CotizaSans-Bold.ttf"), fontWeight: 700 },
] });

const styles = StyleSheet.create({
  page: { fontFamily: "ApprovalReportSans", letterSpacing: 0, fontSize: 9, color: "#20252b", paddingTop: 112, paddingBottom: 48, paddingHorizontal: 34 },
  header: { position: "absolute", top: 25, left: 34, right: 34, borderBottomWidth: 1, borderBottomColor: "#535c66", paddingBottom: 9 },
  brand: { fontSize: 8, color: "#535c66", marginBottom: 4 },
  title: { fontSize: 18, fontWeight: 700, marginBottom: 5 },
  company: { fontSize: 11, fontWeight: 700, marginBottom: 5 },
  small: { fontSize: 8, color: "#454d56", lineHeight: 1.4 },
  context: { borderBottomWidth: 0.6, borderBottomColor: "#abb1b8", paddingBottom: 9, marginBottom: 12 },
  contextLine: { marginBottom: 4, lineHeight: 1.4 },
  case: { borderWidth: 0.6, borderColor: "#abb1b8", borderRadius: 3, padding: 10, marginBottom: 10 },
  caseHeader: { flexDirection: "row", justifyContent: "space-between", gap: 12, marginBottom: 5 },
  identity: { width: "73%" },
  customer: { fontSize: 11, fontWeight: 700, marginBottom: 4, lineHeight: 1.25 },
  project: { fontSize: 10, fontWeight: 700, lineHeight: 1.3, marginBottom: 4 },
  amount: { width: "25%", fontSize: 10, fontWeight: 700, textAlign: "right", lineHeight: 1.4 },
  status: { fontSize: 9, fontWeight: 700, borderTopWidth: 0.6, borderTopColor: "#c6cbd0", paddingTop: 6, marginTop: 6, marginBottom: 4 },
  requirement: { fontSize: 9, lineHeight: 1.45, marginTop: 5 },
  bold: { fontWeight: 700 },
  footer: { position: "absolute", bottom: 20, left: 34, right: 34, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: "#454d56" },
  empty: { padding: 18, borderWidth: 0.6, borderColor: "#abb1b8", fontSize: 11, lineHeight: 1.5 },
});

function dateOnly(value: string) {
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? "Por confirmar" : date.toLocaleDateString("es-MX", { dateStyle: "medium", timeZone: "UTC" });
}

export function ApprovalReportDocument({ report }: { report: ApprovalReport }) {
  const date = new Date(report.generatedAt).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short", hourCycle: "h23", timeZone: "America/Mexico_City" });
  const pending = report.cases.filter(isApprovalPending).length;
  return <Document title={`Aceptaciones y autorizaciones - ${report.tenantName}`} author={report.tenantName} subject="Seguimiento de aceptaciones y validaciones" language="es-MX">
    <Page size="LETTER" style={styles.page}>
      <View style={styles.header} fixed>
        <Text style={styles.brand}>COTIZA / REPORTE DE SEGUIMIENTO</Text>
        <Text style={styles.title}>Aceptaciones y autorizaciones</Text>
        <Text style={styles.company}>{report.tenantName}</Text>
        <Text style={styles.small}>Corte: {date} (Ciudad de México)</Text>
      </View>
      <View style={styles.context} wrap={false}>
        <Text style={styles.contextLine}><Text style={styles.bold}>Perspectiva: </Text>{report.perspective === "received" ? "Solicitudes recibidas para autorizar" : "Seguimiento de solicitudes emitidas"} | {report.audience === "company" ? "Empresa" : "Mi actividad"}</Text>
        <Text style={styles.contextLine}><Text style={styles.bold}>Contenido: </Text>{APPROVAL_REPORT_SCOPES[report.scope]} | {report.cases.length} {report.cases.length === 1 ? "expediente" : "expedientes"} | {pending} por validar</Text>
        <Text style={styles.contextLine}><Text style={styles.bold}>Búsqueda: </Text>{report.search || "Sin filtro de búsqueda"}</Text>
        <Text style={styles.small}>Generado por: {report.generatedBy}. Incluye únicamente los expedientes visibles para este usuario.</Text>
        <Text style={styles.small}>Importes antes de IVA, en la moneda de cada propuesta. La autorización interna, la aceptación del cliente y la consolidación del cierre son etapas diferentes.</Text>
      </View>
      {!report.cases.length ? <Text style={styles.empty}>No hay expedientes que coincidan con el contenido y la búsqueda seleccionados.</Text> : null}
      {report.cases.map((item, index) => {
        const history = isApprovalHistory(item);
        const ready = item.state === "pending" && item.completed === item.required;
        const compact = !item.decisions?.length && item.pendingRequirements.length <= 2 && item.pendingRequirements.every(rule => rule.responsible.length + rule.label.length < 400)
          && (item.customer?.length ?? 0) + item.projectName.length + item.acceptedByName.length < 350;
        return <View key={item.proposalId} style={styles.case} wrap={!compact}>
          <View style={styles.caseHeader} wrap={false} minPresenceAhead={55}>
            <View style={styles.identity}>
              <Text style={styles.customer}>{index + 1}. {item.customer || "Cliente por confirmar"}</Text>
              <Text style={styles.project}>{item.projectName}</Text>
              <Text style={styles.small}>{item.proposalNumber || "Folio por confirmar"}{item.opportunityNumber ? ` | ${item.opportunityNumber}` : ""}</Text>
            </View>
            <Text style={styles.amount}>{item.amount !== null && item.currency ? `${item.amount.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${item.currency}` : "Importe o moneda por confirmar"}</Text>
          </View>
          <Text style={styles.small}>{item.phase === "internal" ? `Solicitud enviada: ${approvalTimestamp(item.requestedAt)} | Solicitó: ${item.requesterName || "Solicitante registrado"}` : `Aceptación registrada: ${dateOnly(item.acceptedOn)} | Registró: ${item.acceptedByName}`}</Text>
          <Text style={styles.small}>Etapa: {item.phase === "internal" ? "Autorización interna de propuesta" : "Validación del cierre aceptado"}</Text>
          <Text style={styles.status}>{ready ? "Lista para consolidar" : APPROVAL_CASE_STATES[item.state].label}{!history ? ` | ${item.completed} de ${item.required} autorizaciones completas` : ""}</Text>
          <Text style={styles.small}>{ready ? "Las autorizaciones están completas. Falta consolidar el cierre." : APPROVAL_CASE_STATES[item.state].next}</Text>
          {isApprovalRejected(item) && !item.decisions?.some(decision => decision.current && decision.decision === "rejected") ? <Text style={styles.requirement}>El estado indica rechazo, pero no hay una decisión nominal con motivo registrada para esta revisión.</Text> : null}
          {!history ? item.pendingRequirements.map((rule, ruleIndex) => <Text key={ruleIndex} style={styles.requirement} orphans={2} widows={2}>
            <Text style={styles.bold}>{rule.observed ? "Observado" : "Pendiente"}: {rule.label}</Text>{"\n"}Responsable: {rule.responsible || "Por asignar"}
          </Text>) : null}
          {item.decisions?.map(decision => <Text key={decision.id} style={styles.requirement} orphans={2} widows={2}>
            <Text style={styles.bold}>{{ approved: "Autorizada", rejected: "Rechazada", waived: "Excepción autorizada", overridden: "Autorización excepcional" }[decision.decision]}: {decision.label}</Text>{"\n"}
            {item.proposalNumber || "Propuesta sin folio"} | {decision.actorName} | {approvalTimestamp(decision.recordedAt)} | {decision.current ? "Revisión actual" : "Historial"}{"\n"}
            Motivo o evidencia: {decision.reason}
          </Text>)}
        </View>;
      })}
      <View style={styles.footer} fixed>
        <Text>Reporte informativo. Imprimirlo no registra ni sustituye una autorización.</Text>
        <Text render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
      </View>
    </Page>
  </Document>;
}
