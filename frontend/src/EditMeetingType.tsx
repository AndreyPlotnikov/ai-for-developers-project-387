import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  meetingTypesGetMeetingType,
  meetingTypesUpdateMeetingType,
  type MeetingType,
} from "./generated/api";
import { MeetingTypesUpdateMeetingTypeBody } from "./generated/validation";
import { meetingTypePath } from "./MeetingTypes";
import { useLoad } from "./load-resource";

const fields = ["name", "description", "durationMinutes"] as const;
type Field = (typeof fields)[number];
type Values = Record<Field, string>;
type Errors = Partial<Values>;

function valuesFor(meetingType: MeetingType): Values {
  return {
    name: meetingType.name,
    description: meetingType.description ?? "",
    durationMinutes: String(meetingType.durationMinutes),
  };
}

function validate(values: Values) {
  return MeetingTypesUpdateMeetingTypeBody.safeParse({
    name: values.name.trim(),
    description: values.description.trim() || undefined,
    durationMinutes: /^\d+$/.test(values.durationMinutes.trim())
      ? Number(values.durationMinutes)
      : NaN,
  });
}

export function EditMeetingType({ id }: { id: string }) {
  const [load] = useState(() => async (signal: AbortSignal) => {
    const response = await meetingTypesGetMeetingType(id, { signal, cache: "no-store" });
    if (response.status === 404) return null;
    if (response.status !== 200) throw new Error("Meeting type unavailable");
    return response.data;
  });
  const resource = useLoad(load);
  const meetingType = resource.data;
  const [values, setValues] = useState<Values>();
  const [errors, setErrors] = useState<Errors>({});
  const [saveError, setSaveError] = useState("");
  const [status, setStatus] = useState<"editing" | "saving" | "failed">("editing");
  const [focusField, setFocusField] = useState<Field>();
  const [updated, setUpdated] = useState<MeetingType>();
  const form = useRef<HTMLFormElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const successHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (status !== "saving" && focusField) {
      form.current?.querySelector<HTMLElement>(`#${focusField}`)?.focus();
      setFocusField(undefined);
    }
  }, [focusField, status]);

  useEffect(() => {
    if (meetingType && !values) setValues(valuesFor(meetingType));
  }, [meetingType, values]);

  useEffect(() => {
    if (status === "failed") submitButton.current?.focus();
  }, [status]);

  useEffect(() => {
    if (updated) successHeading.current?.focus();
  }, [updated]);

  function fieldMessage(field: Field) {
    return MeetingTypesUpdateMeetingTypeBody.shape[field].description ?? "Неверное значение";
  }

  function inputProps(field: Field) {
    if (!values) throw new Error("Meeting type values are not loaded");
    return {
      id: field,
      name: field,
      value: values[field],
      onBlur: () => validateField(field, values),
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const next = { ...values, [field]: event.target.value };
        setValues(next);
        if (errors[field]) validateField(field, next);
      },
      "aria-invalid": !!errors[field],
      "aria-describedby":
        [
          field === "durationMinutes" ? "duration-hint" : undefined,
          errors[field] ? `${field}-error` : undefined,
        ]
          .filter(Boolean)
          .join(" ") || undefined,
    };
  }

  function validateField(field: Field, nextValues: Values) {
    const result = validate(nextValues);
    const invalid = !result.success && result.error.issues.some((issue) => issue.path[0] === field);
    setErrors((current) => ({ ...current, [field]: invalid ? fieldMessage(field) : undefined }));
  }

  function showErrors(nextErrors: Errors) {
    setErrors(nextErrors);
    const field = fields.find((key) => nextErrors[key]);
    if (field) setFocusField(field);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!values) return;

    const result = validate(values);
    if (!result.success) {
      showErrors(
        Object.fromEntries(
          fields
            .filter((field) => result.error.issues.some((issue) => issue.path[0] === field))
            .map((field) => [field, fieldMessage(field)]),
        ),
      );
      return;
    }

    setErrors({});
    setSaveError("");
    setStatus("saving");
    try {
      const response = await meetingTypesUpdateMeetingType(id, result.data);
      if (response.status === 200) {
        setUpdated(response.data);
      } else if (response.status === 400) {
        showErrors(
          Object.fromEntries(
            fields
              .filter((field) => response.data.fieldErrors[field])
              .map((field) => [field, response.data.fieldErrors[field]]),
          ),
        );
        setSaveError(response.data.message ?? "Проверьте введённые данные.");
        setStatus("editing");
      } else if (response.status === 404) {
        setSaveError("Тип встречи не найден");
        setStatus("editing");
      } else {
        setStatus("failed");
      }
    } catch {
      setStatus("failed");
    }
  }

  function fieldError(field: Field) {
    return (
      <p className="field-error" id={`${field}-error`} role="status">
        {errors[field]}
      </p>
    );
  }

  return (
    <section className="meeting-page">
      <a href="/admin/meeting-types">К списку типов встреч</a>
      <div className="meeting-panel">
        {updated ? (
          <>
            <h1 ref={successHeading} tabIndex={-1}>
              Изменения сохранены
            </h1>
            <p>{updated.name}</p>
            <p>
              <a href="/admin/meeting-types">К списку типов</a>
            </p>
            <p>
              <a href={meetingTypePath(updated.id)}>Открыть страницу типа</a>
            </p>
          </>
        ) : resource.status === "loading" ? (
          <>
            <h1>Редактировать тип встречи</h1>
            <p role="status">Загрузка…</p>
          </>
        ) : resource.status === "error" ? (
          <>
            <h1>Не удалось загрузить тип встречи</h1>
            <p role="alert">Не удалось загрузить тип встречи.</p>
            <button className="primary-button" type="button" onClick={resource.refresh}>
              Повторить загрузку
            </button>
          </>
        ) : meetingType === null ? (
          <>
            <h1>Тип встречи не найден</h1>
            <a href="/admin/meeting-types">К списку типов встреч</a>
          </>
        ) : values ? (
          <>
            <h1>Редактировать тип встречи</h1>
            <form ref={form} onSubmit={submit} noValidate>
              <fieldset disabled={status === "saving"}>
                <label htmlFor="name">Название</label>
                <input {...inputProps("name")} required />
                {fieldError("name")}
                <label htmlFor="description">Описание (необязательно)</label>
                <textarea {...inputProps("description")} rows={4} />
                {fieldError("description")}
                <label htmlFor="durationMinutes">Длительность (минуты)</label>
                <input {...inputProps("durationMinutes")} inputMode="numeric" required />
                <p id="duration-hint">
                  Уже созданные встречи не меняются, а новые записи получат новую длительность.
                </p>
                {fieldError("durationMinutes")}
                <button ref={submitButton} className="primary-button" type="submit">
                  {status === "failed" ? "Повторить сохранение" : "Сохранить изменения"}
                </button>
              </fieldset>
              {saveError && <p role="alert">{saveError}</p>}
              {status === "saving" && <p role="status">Сохранение…</p>}
              {status === "failed" && (
                <p role="alert">Не удалось сохранить тип встречи. Повторите сохранение.</p>
              )}
            </form>
          </>
        ) : null}
      </div>
    </section>
  );
}
