import { useEffect, useRef, useState } from "react";
import type { BookingAttempt } from "./booking-attempt";
import { BookingForm } from "./BookingForm";
import { formatCalendarDate, formatSlotTime } from "./calendar-time";
import {
  meetingTypesGetAvailability,
  type AvailabilitySlot,
  type MeetingTypeAvailability,
} from "./generated/api";

type CalendarState = {
  data?: MeetingTypeAvailability;
  selectedDate?: string;
  status: "loading" | "ready" | "error";
  revision: number;
};

export function BookingCalendar({
  meetingTypeId,
  initialAttempt,
  durationMinutes,
  onRefresh: reloadMeetingType,
}: {
  meetingTypeId: string;
  initialAttempt?: BookingAttempt;
  durationMinutes?: number;
  onRefresh: () => void;
}) {
  const [calendar, setCalendar] = useState<CalendarState>({ status: "loading", revision: 0 });
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot>();
  const [locked, setLocked] = useState(!!initialAttempt);
  const [confirmed, setConfirmed] = useState(false);
  const availabilityHeading = useRef<HTMLHeadingElement>(null);
  const { data, selectedDate, status, revision } = calendar;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await meetingTypesGetAvailability(meetingTypeId, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (response.status !== 200) throw new Error("Availability unavailable");
        const data = response.data;
        if (controller.signal.aborted) return;
        setCalendar((current) => {
          if (current.revision !== revision) return current;
          const selectedDate = data.days.some((day) => day.date === current.selectedDate)
            ? current.selectedDate
            : data.days.find((day) => day.slots.length > 0)?.date;
          return { data, selectedDate, status: "ready", revision };
        });
      } catch {
        if (controller.signal.aborted) return;
        setCalendar((current) =>
          current.revision === revision ? { ...current, status: "error" } : current,
        );
      }
    }
    void load();
    return () => controller.abort();
  }, [meetingTypeId, revision]);

  function refresh(date = selectedDate) {
    setSelectedSlot(undefined);
    reloadMeetingType();
    setCalendar((current) => ({
      ...current,
      selectedDate: date,
      status: "loading",
      revision: current.revision + 1,
    }));
  }

  const day = data?.days.find((day) => day.date === selectedDate);
  // The type and the slots load separately, so an owner's edit between the
  // two requests (or a failed type reload) can leave them disagreeing.
  const firstSlot = data?.days.flatMap((day) => day.slots)[0];
  const slotMinutes =
    firstSlot && (Date.parse(firstSlot.endsAt) - Date.parse(firstSlot.startsAt)) / 60_000;
  const outdated =
    durationMinutes !== undefined && slotMinutes !== undefined && slotMinutes !== durationMinutes;
  const ready = status === "ready" && !outdated;
  return (
    <>
      <section
        hidden={confirmed}
        className="meeting-panel booking-calendar"
        aria-labelledby="availability-title"
      >
        <h2 id="availability-title" ref={availabilityHeading} tabIndex={-1}>
          Доступное время
        </h2>
        {data && <p>Часовой пояс владельца: {data.timeZone}</p>}
        {selectedSlot && data && (
          <p role="status">
            Вы выбрали время: {formatSlotTime(selectedSlot.startsAt, data.timeZone)}–
            {formatSlotTime(selectedSlot.endsAt, data.timeZone)}
          </p>
        )}
        <p className="calendar-status" role="status">
          {status === "loading" ? "Загрузка доступного времени…" : ""}
        </p>
        {outdated && status === "ready" && (
          <p role="alert">Сведения о типе встречи изменились. Обновите доступное время.</p>
        )}
        {status === "error" && (
          <p role="alert">
            Не удалось загрузить доступное время. {data && "Показаны ранее загруженные данные."}
          </p>
        )}
        {data || status === "error" || revision > 0 ? (
          <button
            className="secondary-button"
            type="button"
            aria-disabled={status === "loading" || locked}
            onClick={() => {
              if (status !== "loading" && !locked) refresh();
            }}
          >
            {status === "error" ? "Повторить" : "Обновить доступное время"}
          </button>
        ) : null}
        {data && (
          <>
            <h3 id="availability-dates">Даты</h3>
            <ul className="calendar-dates" aria-labelledby="availability-dates">
              {data.days.map(({ date, slots }) => (
                <li key={date}>
                  <button
                    className="secondary-button calendar-date"
                    type="button"
                    aria-pressed={date === selectedDate}
                    aria-disabled={locked}
                    onClick={() => {
                      if (!locked) refresh(date);
                    }}
                  >
                    {formatCalendarDate(date)}
                    {date === selectedDate && <span aria-hidden="true"> ✓</span>}
                    {slots.length === 0 && <small>Нет времени</small>}
                  </button>
                </li>
              ))}
            </ul>
            <div role="status" className="calendar-status">
              {day?.slots.length === 0 && (
                <p>На эту дату нет свободного времени. Выберите другую дату.</p>
              )}
              {data.days.every((day) => day.slots.length === 0) && (
                <p>Нет свободного времени на ближайшие 14 дней.</p>
              )}
            </div>
            {!!day?.slots.length && (
              <>
                <h3 id="availability-slots">Время начала</h3>
                <ul className="calendar-slots" aria-labelledby="availability-slots">
                  {day.slots.map((slot) => (
                    <li key={slot.startsAt}>
                      <button
                        className="secondary-button"
                        type="button"
                        disabled={!ready || locked}
                        aria-pressed={selectedSlot?.startsAt === slot.startsAt}
                        onClick={() => setSelectedSlot(slot)}
                      >
                        {formatSlotTime(slot.startsAt, data.timeZone)}
                        {selectedSlot?.startsAt === slot.startsAt && (
                          <span aria-hidden="true"> ✓</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>
      {(data || initialAttempt) && (
        <BookingForm
          meetingTypeId={meetingTypeId}
          initialAttempt={initialAttempt}
          startsAt={selectedSlot?.startsAt}
          expectedEndsAt={selectedSlot?.endsAt}
          ready={ready}
          onConflict={refresh}
          onConfirmed={() => setConfirmed(true)}
          onLock={setLocked}
          focusSlots={() => availabilityHeading.current?.focus()}
        />
      )}
    </>
  );
}
