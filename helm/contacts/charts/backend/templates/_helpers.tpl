{{- define "backend.fullname" -}}
{{- printf "%s-backend" .Release.Name | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "backend.labels" -}}
app.kubernetes.io/name: backend
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/component: backend
app.kubernetes.io/part-of: contacts
{{- end }}

{{- define "backend.selectorLabels" -}}
app.kubernetes.io/name: backend
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- /* The agent template of /vault/secrets/env: the annotation and the AD-49 agent config render the same */ -}}
{{- /* Every key of the Vault path is exported, so Home__AccessToken (Epic 23) needs no line of its own: it renders when the key exists in secret/data/contacts and is simply absent otherwise (Home then reports HOME_UNAVAILABLE). */ -}}
{{- define "backend.vaultEnvTemplate" -}}
{{`{{ with secret "`}}{{ .Values.vault.kvPath }}{{`" }}`}}
{{`{{ range $k, $v := .Data.data }}`}}
export {{`{{ $k }}`}}="{{`{{ $v }}`}}"
{{`{{ end }}`}}
{{- if .Values.vault.redisPasswordKey }}
{{`{{ with index .Data.data "`}}{{ .Values.vault.redisPasswordKey }}{{`" }}`}}
export Redis__ConnectionString="{{ include "backend.redisHost" . }},password={{`{{ . }}`}}"
{{`{{ end }}`}}
{{- end }}
{{`{{ end }}`}}
{{- end }}

{{- /* The Redis master Service as StackExchange.Redis takes it (host:port) */ -}}
{{- define "backend.redisHost" -}}
{{- printf "%s-redis-master:%v" .Release.Name (.Values.global.redis.port | int) -}}
{{- end }}

{{- /* GG 11.8c: Vault over TLS is on only when the umbrella switch global.vaultTls.enabled and this chart's vault.enabled are both on. The annotations, the CA volume and mount, and the custom agent HCL all read this, so they cannot disagree. Renders "true" or nothing. */ -}}
{{- define "backend.vaultTls" -}}
{{- $t := (.Values.global).vaultTls | default dict -}}
{{- if and $t.enabled .Values.vault.enabled -}}true{{- end -}}
{{- end }}
