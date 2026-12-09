import { BellRing, DoorOpen, PencilRuler, UserX } from 'lucide-react';
import { RequestType } from '../types/control';

interface RequestIconProps {
  type: RequestType;
  className?: string;
}

export function RequestIcon({ type, className = 'w-4 h-4' }: RequestIconProps) {
  switch (type) {
    case RequestType.ABSENCE:
      return <UserX className={className} aria-hidden="true" />;
    case RequestType.SUPPLIES:
      return <PencilRuler className={className} aria-hidden="true" />;
    case RequestType.EMERGENCY_EXIT:
      return <DoorOpen className={className} aria-hidden="true" />;
    case RequestType.URGENT_ATTENDANCE:
      return <BellRing className={className} aria-hidden="true" />;
  }
}
