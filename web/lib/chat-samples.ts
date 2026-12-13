// Questions the chat surfaces offer when a conversation is empty. Each one is
// something the ten agent tools (api/services/agent.py) can answer, and every
// id in them is a node in the graph: customers 12, 8460 and 12000, station
// A0022715. A sample that names a missing id demos an empty answer.

import type { Persona } from "./types";

export const CHAT_SAMPLES: Record<Persona, readonly string[]> = {
  marketing: [
    "쿠폰 1,000원을 30일 동안 발급하면 전환율과 ROI가 어떻게 되는지 시뮬레이션해줘",
    "고급휘발유를 주로 넣는 30대 고객을 찾아줘",
    "고객 12와 닮은 고객을 상위 5%까지 넓혀줘",
    "디젤에서 고급휘발유로 바꾼 고객에게 맞는 캠페인을 제안해줘",
  ],
  strategy: [
    "고객 12는 어떤 클러스터에 속하고 그 군집의 행동 특징은 뭐야",
    "디젤에서 고급휘발유로 전환한 고객 패턴을 찾아줘",
    "고객 12의 최근 거래와 앱 활동을 요약해줘",
    "고객 12와 1-hop으로 연결된 노드를 클래스별로 정리해줘",
  ],
  "data-ai": [
    "고급휘발유와 보통휘발유를 섞어 넣는 것으로 보이는 고객을 찾아줘",
    "고객 12, 8460, 12000의 클러스터 분포를 비교해줘",
    "앱은 자주 쓰는데 주유가 줄어든 고객을 검색해줘",
    "고객 12에서 2-hop까지 연결된 노드를 클래스별로 세어줘",
  ],
  crm: [
    "고객 12의 멤버십 등급과 약관 동의 상태를 알려줘",
    "PLCC를 가진 Black 등급 고객을 찾아줘",
    "마케팅 수신에 동의하지 않은 고객에게 쿠폰 문자를 보내도 되는지 알려줘",
    "고객 12와 닮은 고객을 찾아 등급 분포를 정리해줘",
  ],
  "retail-ops": [
    "서울시청(위도 37.5665, 경도 126.9780) 반경 3km 주유소를 상표별로 보여줘",
    "서울에 있는 GS칼텍스 셀프 주유소를 찾아줘",
    "주유소 A0022715에 연결된 권역과 거래를 보여줘",
    "경기에서 경유를 주로 넣는 고객의 특징을 요약해줘",
  ],
};

/** The station helper on the competition map (scenario H). */
export const STATION_SAMPLES: readonly string[] = [
  "서울시청(위도 37.5665, 경도 126.9780) 반경 3km 주유소를 상표별로 세어줘",
  "강남역(위도 37.4979, 경도 127.0276) 반경 2km에서 가장 가까운 GS칼텍스 주유소 5곳",
  "서울에 있는 GS칼텍스 셀프 주유소를 찾아줘",
  "주유소 A0022715에 연결된 권역과 거래를 보여줘",
];
