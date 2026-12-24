import GeoMakerProvas.Basico

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- Fração de lixiviação da FAO-29 (Eq. 9): LR = ECw / (5 ECe − ECw). -/
def lixiviacao (ecw ece : K) : K := ecw / (5 * ece - ecw)

/-- Lâmina com lixiviação da FAO-29 (Eq. 7): AW = ET / (1 − LR). -/
def comLixiviacao (et lr : K) : K := et / (1 - lr)

/-- Lâmina bruta: a que sai da bomba para que `liquida` chegue às raízes com a eficiência `ef`. -/
def bruta (liquida ef : K) : K := liquida / ef

/-- A lixiviação é possível (0 ≤ LR < 1) exatamente quando a água tem CE menor que 2,5 vezes a tolerada no solo. -/
theorem lixiviacao_viavel {ecw ece : K} (hw : 0 ≤ ecw) (hd : 0 < 5 * ece - ecw) :
    0 ≤ lixiviacao ecw ece ∧ (lixiviacao ecw ece < 1 ↔ ecw < 5 / 2 * ece) := by
  refine ⟨div_nonneg hw hd.le, ?_⟩
  rw [lixiviacao, div_lt_one hd]
  constructor <;> intro h <;> linarith

/-- Água mais salgada pede mais lixiviação. -/
theorem lixiviacao_cresce {ecw ecw' ece : K} (hw : 0 ≤ ecw) (h : ecw ≤ ecw') (hd : 0 < 5 * ece - ecw') :
    lixiviacao ecw ece ≤ lixiviacao ecw' ece := by
  unfold lixiviacao
  rw [div_le_div_iff₀ (by linarith) hd]
  nlinarith [mul_nonneg hw (sub_nonneg.mpr h)]

/-- **A lixiviação aplica só o necessário**: o que passa da ET é exatamente a fração LR da água aplicada. -/
theorem sobra_e_a_fracao {et lr : K} (h1 : lr < 1) : comLixiviacao et lr - et = lr * comLixiviacao et lr := by
  have : (1 - lr) ≠ 0 := by linarith
  unfold comLixiviacao
  field_simp
  ring

/-- A lâmina com lixiviação cobre a ET. -/
theorem com_lixiviacao_cobre {et lr : K} (he : 0 ≤ et) (h0 : 0 ≤ lr) (h1 : lr < 1) : et ≤ comLixiviacao et lr := by
  have h := sobra_e_a_fracao (et := et) h1
  have : 0 ≤ comLixiviacao et lr := div_nonneg he (by linarith)
  nlinarith [mul_nonneg h0 this]

/-- A perda do sistema é a fração (1 − eficiência) da lâmina bruta, e a bruta nunca é menor que a líquida. -/
theorem perda_do_sistema {liquida ef : K} (hl : 0 ≤ liquida) (h0 : 0 < ef) (h1 : ef ≤ 1) :
    bruta liquida ef - liquida = (1 - ef) * bruta liquida ef ∧ liquida ≤ bruta liquida ef := by
  unfold bruta
  refine ⟨by field_simp, ?_⟩
  rw [le_div_iff₀ h0]
  nlinarith

/-- **Sistema mais eficiente gasta menos água** para a mesma cultura. -/
theorem mais_eficiente_gasta_menos {liquida ef ef' : K} (hl : 0 ≤ liquida) (h0 : 0 < ef) (h : ef ≤ ef') :
    bruta liquida ef' ≤ bruta liquida ef :=
  div_le_div_of_nonneg_left hl h0 h

/-- Rendimento relativo com sais (Eq. 8.19 do FAO-56 de 2025), em %: 100 − b (ECe − limiar), entre 0 e 100. -/
def rendimento (b limiar ece : K) : K := limitar (100 - b * (ece - limiar)) 0 100

/-- O rendimento estimado fica entre 0 e 100%. -/
theorem rendimento_entre (b limiar ece : K) : 0 ≤ rendimento b limiar ece ∧ rendimento b limiar ece ≤ 100 :=
  limitar_entre (by norm_num) _

/-- Até o limiar da cultura, o sal não tira rendimento; acima dele, mais sal nunca aumenta o rendimento. -/
theorem rendimento_com_sal {b limiar : K} (hb : 0 ≤ b) :
    (∀ ece, ece ≤ limiar → rendimento b limiar ece = 100) ∧
      (∀ ece ece', ece ≤ ece' → rendimento b limiar ece' ≤ rendimento b limiar ece) := by
  constructor
  · intro ece h
    unfold rendimento limitar
    have : 100 ≤ 100 - b * (ece - limiar) := by nlinarith
    rw [max_eq_left (by linarith), min_eq_right this]
  · intro ece ece' h
    unfold rendimento limitar
    exact min_le_min_right _ (max_le_max_right _ (by nlinarith))

/-- Interpolação do percentil de ano seco: fica entre as duas chuvas vizinhas da série ordenada. -/
theorem interpolado_entre {v w t : K} (h : v ≤ w) (h0 : 0 ≤ t) (h1 : t ≤ 1) :
    v ≤ v + t * (w - v) ∧ v + t * (w - v) ≤ w :=
  ⟨by nlinarith [mul_nonneg h0 (sub_nonneg.mpr h)], by nlinarith [mul_nonneg (sub_nonneg.mpr h1) (sub_nonneg.mpr h)]⟩

/-- Necessidade mensal de irrigação: ETc menos a chuva de ano seco, nunca negativa. -/
def necessidade (etc p80 : K) : K := max 0 (etc - p80)

/-- A necessidade calculada, somada à chuva de ano seco, cobre a ETc do mês, e não sobra quando falta chuva. -/
theorem necessidade_cobre (etc p80 : K) :
    0 ≤ necessidade etc p80 ∧ etc ≤ necessidade etc p80 + p80 ∧
      (p80 ≤ etc → necessidade etc p80 + p80 = etc) := by
  unfold necessidade
  refine ⟨le_max_left _ _, by linarith [le_max_right 0 (etc - p80)], fun h => ?_⟩
  rw [max_eq_right (by linarith)]
  ring

/-- Dose de calcário pela saturação por bases (motor.js): NC = T (V2 − V1) / PRNT × (camada / 20). -/
def calagem (t v1 v2 prnt camada : K) : K := max 0 ((v2 - v1) * t / prnt * (camada / 20))

/-- **A dose de calcário é a exata**: aplicada na camada calculada, leva a saturação por bases de V1 a V2. -/
theorem calagem_chega_em_v2 {t v1 v2 prnt camada : K} (ht : 0 < t) (hp : 0 < prnt) (hc : 0 < camada) (h : v1 ≤ v2) :
    v1 + calagem t v1 v2 prnt camada * prnt / t / (camada / 20) = v2 := by
  have h0 : 0 ≤ (v2 - v1) * t / prnt * (camada / 20) := by
    have := sub_nonneg.mpr h
    positivity
  unfold calagem
  rw [max_eq_right h0]
  field_simp
  ring

/-- Com V1 já no alvo ou acima, a dose é zero: o laudo não recomenda calcário à toa. -/
theorem calagem_zero {t v1 v2 prnt camada : K} (ht : 0 < t) (hp : 0 < prnt) (hc : 0 < camada) (h : v2 ≤ v1) :
    calagem t v1 v2 prnt camada = 0 := by
  unfold calagem
  refine max_eq_left ?_
  have h1 : (v2 - v1) * t ≤ 0 := mul_nonpos_of_nonpos_of_nonneg (by linarith) ht.le
  exact mul_nonpos_of_nonpos_of_nonneg (div_nonpos_of_nonpos_of_nonneg h1 hp.le) (by positivity)

/-- Penman-Monteith do FAO-56 de 1998 (Eq. 6): parte da radiação mais parte do vento e do ar seco. -/
def et0Radiacao (delta gama rn g u2 : K) : K := 408 / 1000 * delta * (rn - g) / (delta + gama * (1 + 34 / 100 * u2))
def et0Ar (delta gama t u2 es ea : K) : K :=
  gama * 900 / (t + 273) * u2 * (es - ea) / (delta + gama * (1 + 34 / 100 * u2))
def et0 (delta gama rn g t u2 es ea : K) : K :=
  (408 / 1000 * delta * (rn - g) + gama * 900 / (t + 273) * u2 * (es - ea)) / (delta + gama * (1 + 34 / 100 * u2))

/-- **As duas parcelas da ET0 somam o total** e nenhuma é negativa (radiação líquida ≥ G e ar não saturado). -/
theorem et0_em_duas_parcelas {delta gama rn g t u2 es ea : K} (hd : 0 < delta) (hg : 0 < gama) (hu : 0 ≤ u2)
    (ht : 0 < t + 273) (hr : g ≤ rn) (hv : ea ≤ es) :
    et0 delta gama rn g t u2 es ea = et0Radiacao delta gama rn g u2 + et0Ar delta gama t u2 es ea ∧
      0 ≤ et0Radiacao delta gama rn g u2 ∧ 0 ≤ et0Ar delta gama t u2 es ea := by
  have h1 := sub_nonneg.mpr hr
  have h2 := sub_nonneg.mpr hv
  refine ⟨by unfold et0 et0Radiacao et0Ar; rw [add_div], ?_, ?_⟩
  · unfold et0Radiacao
    positivity
  · unfold et0Ar
    positivity

/-- Mais radiação líquida, com o resto igual, nunca diminui a ET0. -/
theorem et0_cresce_com_radiacao {delta gama rn rn' g t u2 es ea : K} (hd : 0 < delta) (hg : 0 < gama) (hu : 0 ≤ u2)
    (h : rn ≤ rn') : et0 delta gama rn g t u2 es ea ≤ et0 delta gama rn' g t u2 es ea := by
  have hs : 0 < delta + gama * (1 + 34 / 100 * u2) := by positivity
  unfold et0
  rw [div_le_div_iff_of_pos_right hs]
  nlinarith [mul_le_mul_of_nonneg_left h hd.le]

end GeoMaker
