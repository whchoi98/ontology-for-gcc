# ADR 0023 — 챗과 요약 모델을 Claude Sonnet 5.5로 전환하고 effort로 깊이를 조절

- Status: Accepted
- Date: 2026-12-13
- Deciders: 개발팀
- Tags: bedrock, model, chat, sse
- Related: [ADR-0014](0014-iam-scope-down-task-role.md), `prompts/sse-agent-design.md`

## Context

챗(시나리오 B)과 시나리오 요약은 Bedrock Converse API로 Claude Sonnet 4.6(`global.anthropic.claude-sonnet-4-6`)을 호출했다. 자매 데모 `ontology-for-mfg`가 2026-12-13에 Claude Sonnet 5.5로 옮겼고, 두 데모가 같은 모델과 같은 호출 방식을 쓰도록 GCC도 옮긴다.

Sonnet 5.5는 Converse 요청과 응답에서 4.6과 다르게 동작한다. 2026-12-13에 ap-northeast-2에서 `global.anthropic.claude-sonnet-5-5` inference profile로 확인한 내용이다.

- `temperature`를 보내면 `ValidationException: temperature is deprecated for this model`로 거부한다.
- 답하기 전에 생각(thinking)을 하고, 그 토큰이 `maxTokens`에 포함된다. 예산이 작으면 글이 나오기 전에 `max_tokens`로 끝난다.
- 응답의 첫 content 블록이 reasoning일 수 있다. `content[0]['text']`로 읽으면 `KeyError`가 발생한다.
- 도구 루프에서 reasoning 블록을 서명과 함께 그대로 다음 요청에 돌려보내야 한다. 빠뜨리거나 고치면 다음 라운드가 거부된다.
- 턴이 `end_turn`이 아닌 `refusal`이나 `max_tokens`로 끝날 수 있다.

화면과 API 사이에는 CloudFront가 있고 origin read timeout이 30초다. 생각하는 동안에는 스트림에 글이 나오지 않으므로, 생각이 길면 첫 토큰 전에 연결이 끊긴다.

## Decision

챗과 요약의 기본 모델을 `global.anthropic.claude-sonnet-5-5`로 바꾸고, 모델 호출을 `api/services/bedrock.py` 한 곳에서 Sonnet 5.5의 규칙에 맞춘다. 요청에는 sampling 파라미터를 설정하지 않고 `inferenceConfig`에 `maxTokens`만 보낸다. 생각의 깊이는 `additionalModelRequestFields.output_config.effort`로 보내고 값은 환경 변수 `GCC_SONNET_EFFORT`에서 읽는다. 기본값은 `low`다. 응답의 글은 `text_of()`와 `stream_text()`로 읽고, 도구 루프는 `StreamedMessage`가 스트림 순서대로 다시 조립한 assistant 메시지(reasoning 블록 포함)를 다음 라운드에 그대로 보낸다. `end_turn`이 아닌 종료는 `stop_reason`과 화면에 보일 문장 `stop_note`로 클라이언트에 전달한다.

## Alternatives Considered

- **Sonnet 4.6 유지** — 변경이 없다. mfg와 모델이 달라져 두 데모의 답변 품질과 호출 코드를 따로 관리해야 한다.
- **effort를 모델 기본값(`high`)으로 사용** — 답변이 더 깊을 수 있다. 생각 시간이 길어져 CloudFront 30초 제한 안에 첫 토큰이 나오지 않을 위험이 커진다. 필요하면 `GCC_SONNET_EFFORT`로 올릴 수 있으므로 기본값으로는 선택하지 않았다.
- **호출 지점마다 개별 수정** — 여섯 곳(챗, 인사이트, 요약, 날씨, 클러스터 라벨, 외부 시그널)이 `content[0]['text']`와 `temperature`를 저마다 갖고 있었다. 한 곳이라도 빠뜨리면 그 시나리오만 실패한다. 래퍼로 모았다.
- **Haiku 4.5도 함께 전환** — `haiku_model` 설정은 현재 API 호출 경로에서 쓰지 않는다. mfg도 Haiku는 4.5로 두었다. 이번 범위에서 제외했다.

## Consequences

### Positive

- mfg와 같은 모델, 같은 요청 형식을 쓴다.
- reasoning 블록 재전송, `text_of()`, stop reason 처리가 래퍼 한 곳에 있고 테스트(`tests/services/test_bedrock.py`, `tests/api/test_chat.py`)로 고정된다.
- 차단, 거부, 길이 제한으로 끝난 답변이 화면에 이유와 함께 표시되고, 다음 질문의 맥락으로 다시 전송되지 않는다.

### Negative

- 같은 질문의 답변 문구가 실행마다 달라질 수 있다. `temperature`로 고정할 방법이 없다.
- 생각 토큰이 `maxTokens`에 포함되므로 예산을 크게 잡았다(기본 8192). 긴 답변의 출력 토큰 비용이 늘 수 있다.
- `effort=low`는 여러 단계 추론이 필요한 질문에서 답이 얕을 수 있다.

### Neutral

- IAM 변경은 없다. task role의 `inference-profile/global.*`와 `foundation-model/anthropic.claude-*` 패턴이 새 모델을 포함한다(ADR-0014).
- 오프라인 합성 데이터 생성기(`data/synthetic/_bedrock.py`)와 `scripts/label_communities.py`는 이번 전환 대상이 아니다. 각각 Sonnet 4.6과 Haiku 4.5를 `temperature`와 함께 호출한다.

## Implementation Notes

- Files touched: `api/config.py`, `api/services/bedrock.py`, `api/routers/chat.py`, `api/services/{followups,insight_summary,weather_pipeline,cluster_pipeline,guardrails,agent,sse}.py`, `api/routers/{insights,external_signal,ops_resources}.py`, `scripts/label_codegraph_communities.py`, `infra-cdk/lib/compute-stack.ts`, `.env.example`.
- 환경 변수: `BEDROCK_CHAT_MODEL_ID=global.anthropic.claude-sonnet-5-5`, 새 변수 `GCC_SONNET_EFFORT`(`low` | `medium` | `high` | `xhigh` | `max`, 빈 값이면 모델 기본값).
- 배포: API 이미지를 다시 빌드하고 compute 스택을 배포해야 적용된다. task definition의 환경 변수가 모델을 정한다.
- Rollback plan: task definition에서 `BEDROCK_CHAT_MODEL_ID`를 `global.anthropic.claude-sonnet-4-6`으로 되돌린다. 래퍼는 4.6에도 `output_config.effort`를 보내고 `temperature`는 보내지 않는다. 4.6은 두 가지를 모두 받는다.

## References

- 자매 저장소 `ontology-for-mfg`의 0.6.0 변경 (2026-12-13)
- `api/services/bedrock.py` 모듈 docstring
