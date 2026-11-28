{{- define "notebook.fullname" -}}
{{- if contains .Chart.Name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name .Chart.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "notebook.labels" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end -}}

{{- define "notebook.selector" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{/*
The database password: the value, else the one already in the cluster, else a new one on a
fresh install. Without a cluster to ask (helm template, Argo CD) a generated password would
differ at every render while PostgreSQL keeps its first one, so the chart then asks for the
value. The Namespace lookup tells a reachable cluster from an offline render.
*/}}
{{- define "notebook.dbPassword" -}}
{{- if .Values.postgresql.password -}}
{{- .Values.postgresql.password -}}
{{- else -}}
{{- $existing := lookup "v1" "Secret" .Release.Namespace (printf "%s-db" (include "notebook.fullname" .)) -}}
{{- if and $existing $existing.data (index $existing.data "password") -}}
{{- index $existing.data "password" | b64dec -}}
{{- else if lookup "v1" "Namespace" "" .Release.Namespace -}}
{{- randAlphaNum 32 -}}
{{- else -}}
{{- required "postgresql.password is required when the chart is rendered without access to the cluster (helm template, Argo CD): a generated password would change at every render. Set it, for example with --set postgresql.password=... or from your secret manager." "" -}}
{{- end -}}
{{- end -}}
{{- end -}}
